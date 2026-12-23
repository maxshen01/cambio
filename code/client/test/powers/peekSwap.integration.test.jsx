// Hold the real server acknowledgement to check privacy and controls on four connected boards.
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { io as connectClient } from 'socket.io-client';
import { expect, it } from 'vitest';
import { createServer } from '../../../server/src/server.js';
import { activeGame } from '../../../server/test/helpers/activeGame.js';
import { App } from '../../src/App.jsx';
import { CARD_BACK_IMAGE } from '../../../shared/cardCatalog.js';

it.each([
  { power: 'onePeekSwap', count: 1, skip: true },
  { power: 'twoPeekSwap', count: 2, skip: false },
])('four boards wait for $power acknowledgement before resolving the power', async ({ power, count, skip }) => {
  const { httpServer, io, gameState } = createServer();
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const sockets = [], views = [];
  const user = userEvent.setup();
  const query = index => within(views[index].container);
  const hand = (index, seat) => within(query(index).getByRole('listitem', { name: `Seat ${seat}` }));
  try {
    for (let index = 0; index < 4; index++) {
      const socket = connectClient(`http://127.0.0.1:${httpServer.address().port}`, {
        autoConnect: false, reconnection: false, forceNew: true, transports: ['websocket'],
      });
      sockets.push(socket);
      views.push(render(<App socket={socket} />));
      await waitFor(() => expect(query(index).getByRole('status')).toHaveTextContent('Connected'));
      // Join is fixture setup; the feature actions below use realistic UI interactions.
      fireEvent.change(query(index).getByRole('textbox'), { target: { value: `Player ${index + 1}` } });
      await user.click(query(index).getByRole('button', { name: 'Join lobby' }));
      await waitFor(() => expect(query(index).queryByRole('dialog')).not.toBeInTheDocument());
    }
    Object.assign(gameState, activeGame(sockets.map(socket => socket.id)));
    const index = gameState.deck.cards.findIndex(card => card.power === power);
    expect(index).toBeGreaterThanOrEqual(0);
    gameState.deck.cards.push(...gameState.deck.cards.splice(index, 1));
    const cards = gameState.players.flatMap(player => player.hand.map(slot => ({ playerId: player.id, handSlotId: slot.handSlotId, faceUp: false })));
    for (const socket of sockets) {
      io.sockets.sockets.get(socket.id).emit('dealComplete', { cards });
      io.sockets.sockets.get(socket.id).emit('turnChanged', { playerId: sockets[0].id });
    }
    await waitFor(() => expect(query(0).getByRole('button', { name: 'Draw from deck' })).toBeEnabled());
    await user.click(query(0).getByRole('button', { name: 'Draw from deck' }));
    await query(0).findByRole('img', { name: 'Drawn card for Player 1, face up' });

    await user.click(await query(0).findByRole('button', { name: 'Use', exact: true }));
    await waitFor(() => expect(hand(0, 1).getByRole('button', { name: 'Peek at slot 1' })).toBeEnabled());
    for (let slot = 1; slot <= count; slot++) {
      await user.click(hand(0, 1).getByRole('button', { name: `Peek at slot ${slot}` }));
    }

    const finish = await query(0).findByRole('button', { name: `Finish peek at slot ${count}` });
    expect(hand(0, 1).getAllByRole('img', { name: /face up/ })).toHaveLength(count);
    for (let viewer = 1; viewer < 4; viewer++) {
      await waitFor(() => expect(views[viewer].container.querySelectorAll('.setup-hand__slot--peeked')).toHaveLength(count));
      expect(hand(viewer, 1).queryByRole('img', { name: /face up/ })).not.toBeInTheDocument();
      expect(query(viewer).queryByRole('button', { name: /Finish peek/ })).not.toBeInTheDocument();
      expect(query(viewer).queryByRole('complementary')).not.toBeInTheDocument();
    }
    // Let the domain action run immediately, withholding only the reply to the drawer.
    const replies = [];
    const sent = [];
    sockets[0].onAnyOutgoing(event => sent.push(event));
    io.sockets.sockets.get(sockets[0].id).use((packet, next) => {
      if (packet[0] === 'finishPowerPeek') {
        const ack = packet[2];
        packet[2] = result => replies.push({ ack, result });
      }
      next();
    });
    await user.click(finish);
    expect(hand(0, 1).queryByRole('img', { name: /face up/ })).not.toBeInTheDocument();
    await waitFor(() => expect(replies).toHaveLength(1));
    expect(replies[0].result).toEqual({ ok: true, next: 'awaitingSwap' });
    expect(gameState.pendingPower?.stage).toBe('awaitingSwap');
    expect(gameState.turn).toBe(sockets[0].id);
    for (let viewer = 0; viewer < 4; viewer++) expect(query(viewer).getByRole('img', { name: 'Drawn card for Player 1, face up' })).toBeVisible();
    expect(query(0).queryByRole('button', { name: /Swap slot|Don't use|Finish peek/ })).not.toBeInTheDocument();
    for (const seat of [1, 2, 3]) fireEvent.click(hand(0, seat).getByRole('img', { name: 'Slot 1, face down' }));
    expect(sent).toEqual(['finishPowerPeek']);
    replies[0].ack(replies[0].result);
    await waitFor(() => expect(hand(0, 2).getByRole('button', { name: 'Swap slot 1' })).toBeEnabled());
    expect(views[0].container.querySelector('.setup-hand__slot--selected')).toBeNull();
    const [a, b] = [gameState.players[1].hand[0].card, gameState.players[2].hand[0].card];
    if (skip) {
      await user.click(query(0).getByRole('button', { name: "Don't use" }));
    } else {
      for (const seat of [2, 3]) await user.click(hand(0, seat).getByRole('button', { name: 'Swap slot 1' }));
    }

    for (let viewer = 0; viewer < 4; viewer++) {
      await waitFor(() => expect(query(viewer).getByRole('listitem', { name: 'Seat 2' })).toHaveAttribute('aria-current', 'true'));
      expect(query(viewer).queryByRole('img', { name: /Drawn card/ })).not.toBeInTheDocument();
      expect(views[viewer].container.querySelector('.setup-hand__slot--selected')).toBeNull();
      for (const image of views[viewer].container.querySelectorAll('.setup-hand .setup-card')) expect(image).toHaveAttribute('src', CARD_BACK_IMAGE);
    }
    expect(sent).toEqual(['finishPowerPeek', skip ? 'skipPower' : 'choosePowerSwap']);
    expect(gameState.players[1].hand[0].card).toBe(skip ? a : b);
    expect(gameState.players[2].hand[0].card).toBe(skip ? b : a);
  } finally {
    views.forEach(view => view.unmount());
    sockets.forEach(socket => socket.disconnect());
    await new Promise(resolve => io.close(resolve));
  }
}, 15000);
