// Hold only the matcher's result until its reveal expires on four connected boards.
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { io as connectClient } from 'socket.io-client';
import { expect, it } from 'vitest';
import { createServer } from '../../../server/src/server.js';
import { activeGame } from '../../../server/test/helpers/activeGame.js';
import { putMatchCard } from '../../../server/test/helpers/matchRoom.js';
import { CARD_IMAGES } from '../../../shared/cardCatalog.js';
import { App } from '../../src/App.jsx';

it('a late opponent win updates the matcher, allows the gift and resumes the turn on all boards', async () => {
  const { httpServer, io, gameState } = createServer();
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const sockets = [];
  const boards = [];
  try {
    for (let i = 0; i < 4; i++) {
      const socket = connectClient('http://127.0.0.1:' + httpServer.address().port, {
        autoConnect: false, reconnection: false, forceNew: true, transports: ['websocket'],
      });
      sockets.push(socket);
      const board = render(<App socket={socket} />);
      boards.push(board);
      const ui = within(board.container);
      await waitFor(() => expect(ui.getByRole('status')).toHaveTextContent('Connected'));
      fireEvent.change(ui.getByRole('textbox'), { target: { value: 'Player ' + (i + 1) } });
      fireEvent.click(ui.getByRole('button', { name: 'Join lobby' }));
      await waitFor(() => expect(ui.queryByRole('dialog')).not.toBeInTheDocument());
    }
    Object.assign(gameState, activeGame(sockets.map(socket => socket.id)));
    const deck = gameState.deck.cards;
    const [top] = deck.splice(deck.findIndex(card => card.rank === 5 && card.suit === 'clubs'), 1);
    gameState.discardPile.cards.push(top);
    gameState.discardPile.topMatchStatus = 'eligible';
    const winner = putMatchCard(gameState, 1, 1, 5, 'hearts');
    const cards = gameState.players.flatMap(player => player.hand.map(slot => ({
      playerId: player.id, handSlotId: slot.handSlotId, faceUp: false,
    })));
    io.emit('dealComplete', { cards });
    io.emit('turnChanged', { playerId: sockets[0].id });
    io.emit('discardPileUpdated', { top: { cardId: top.cardId } });
    io.emit('turnChanged', { playerId: sockets[0].id });

    const matcher = within(boards[0].container);
    await matcher.findByAltText('Discard pile');
    const hand = within(matcher.getByLabelText('Seat 2'));
    const target = await hand.findByRole('button', { name: 'Match slot 1' });
    const [receiveResult] = sockets[0].listeners('matchResult');
    sockets[0].off('matchResult', receiveResult);
    const delayed = new Promise(resolve => sockets[0].once('matchResult', resolve));
    fireEvent.click(target);
    const notice = await delayed;
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); });
    expect(hand.getByRole('img', { name: 'Slot 1, face down' })).toBeInTheDocument();
    expect(matcher.getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[top.cardId]);
    act(() => receiveResult(notice));
    for (const board of boards) {
      expect(within(board.container).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[winner.cardId]);
      expect(board.container.querySelector('[aria-label="Seat 2"] [data-slot="1"] img')).toBeNull();
    }
    fireEvent.click(matcher.getByRole('button', { name: 'Give slot 1' }));
    await waitFor(() => {
      expect(matcher.getByRole('button', { name: 'Draw from deck' })).toBeEnabled();
      for (const board of boards) {
        expect(within(board.container).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[winner.cardId]);
        expect(board.container.querySelector('[aria-label="Seat 1"] [data-slot="1"] img')).toBeNull();
        expect(board.container.querySelectorAll('[aria-label="Seat 2"] img')).toHaveLength(5);
      }
    });
  } finally {
    boards.forEach(board => board.unmount());
    sockets.forEach(socket => socket.disconnect());
    await new Promise(resolve => io.close(resolve));
  }
}, 15000);
