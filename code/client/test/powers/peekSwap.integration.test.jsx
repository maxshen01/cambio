// Hold the real server acknowledgement to check privacy and controls on four connected boards.
import { fireEvent, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';
import { CARD_BACK_IMAGE, CARD_IMAGES } from '../../../shared/cardCatalog.js';

it.each([
  { power: 'onePeekSwap', count: 1, skip: true },
  { power: 'onePeekSwap', count: 1, skip: false },
  { power: 'twoPeekSwap', count: 2, skip: false },
])('four boards wait for $power acknowledgement before resolving the power (skip=$skip)', async ({ power, count, skip }) => {
  const { gameState, user, query, drawPower, expectTurn, close, views, io, sockets, hand } = await connectedGame({ draws: [count === 1 ? 12 : 13] });
  try {
    const held = await drawPower(0);
    expect(held.power).toBe(power);
    await user.click(await query(0).findByRole('button', { name: 'Use', exact: true }));
    await waitFor(() => expect(hand(0, 1).getByRole('button', { name: 'Peek at slot 1' })).toBeEnabled());
    for (let slot = 1; slot <= count; slot++) {
      await user.click(hand(0, 1).getByRole('button', { name: `Peek at slot ${slot}` }));
    }

    const finish = await query(0).findByRole('button', { name: `Finish peek at slot ${count}` });
    expect(hand(0, 1).getAllByRole('img', { name: /face up/ })).toHaveLength(count);
    for (let slot = 1; slot <= count; slot++) {
      expect(hand(0, 1).getByAltText('Slot ' + slot + ', face up'))
        .toHaveAttribute('src', CARD_IMAGES[gameState.players[0].hand[slot - 1].card.cardId]);
    }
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

    await expectTurn(1);
    expect(gameState.discardPile.cards.at(-1)).toBe(held);
    for (const viewer of views.keys()) {
      expect(views[viewer].container.querySelector('.setup-hand__slot--selected')).toBeNull();
      for (const image of views[viewer].container.querySelectorAll('.setup-hand .setup-card')) expect(image).toHaveAttribute('src', CARD_BACK_IMAGE);
    }
    expect(sent).toEqual(['finishPowerPeek', skip ? 'skipPower' : 'choosePowerSwap']);
    expect(gameState.players[1].hand[0].card).toBe(skip ? a : b);
    expect(gameState.players[2].hand[0].card).toBe(skip ? b : a);
  } finally {
    await close();
  }
}, 15000);
