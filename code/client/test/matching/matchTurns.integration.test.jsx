// IT-03a and competing matches use real discards and the occupied slots from the opening deal.
import { fireEvent, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';
import { CARD_BACK_IMAGE, CARD_IMAGES } from '../../../shared/cardCatalog.js';

async function discard({ button, user, expectTurn }, owner) {
  await user.click(button(owner, 'Draw from deck'));
  await waitFor(() => expect(button(owner, 'Discard drawn card')).toBeEnabled());
  await user.click(button(owner, 'Discard drawn card'));
  await expectTurn((owner + 1) % 4);
}

it('IT-03a: four self-matches empty a hand and a discard draw restores only slot one', async () => {
  // Seat one holds the hearts ace through four. Each successive turn supplies the matching club.
  const game = await connectedGame({ draws: [1, 2, 3, 4, 5] });
  const { sockets, views, hand, query, button, gameState, user, expectTurn, close } = game;
  try {
    const player = gameState.players[0];
    const lastCard = player.hand[3].card;
    for (let owner = 0; owner < 4; owner++) {
      await discard(game, owner);
      const slot = owner + 1;
      const match = hand(0, 1).getByRole('button', { name: 'Match slot ' + slot });
      await waitFor(() => expect(match).toBeEnabled());
      await user.click(match);
      await waitFor(() => {
        expect(player.hand).toHaveLength(4 - slot);
        for (const viewer of views.keys()) {
          expect(query(viewer).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[26 + slot]);
          expect(hand(viewer, 1).queryByAltText('Slot ' + slot + ', face down')).not.toBeInTheDocument();
        }
      });
    }

    await expectTurn(0);
    const events = sockets.map(() => []);
    sockets.forEach((socket, index) => socket.onAny((event, payload) => events[index].push({ event, payload })));
    await user.click(button(0, 'Draw from discard'));
    await expectTurn(1);
    expect(player.hand).toHaveLength(1);
    expect(player.hand[0].card).toBe(lastCard);
    for (const viewer of views.keys()) {
      expect(events[viewer].map(entry => entry.event)).toEqual(['cardDrawn', 'discardPileUpdated', 'turnChanged']);
      expect(events[viewer][0].payload).toEqual({
        playerId: sockets[0].id, source: 'discard', faceUp: true, cardId: lastCard.cardId,
        placedHandSlotId: 1, availablePower: null,
      });
      expect(hand(viewer, 1).getByAltText('Slot 1, face down')).toHaveAttribute('src', CARD_BACK_IMAGE);
      expect(hand(viewer, 1).getAllByAltText(/^Slot /)).toHaveLength(1);
      expect(query(viewer).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[4]);
      expect(hand(viewer, 1).getByRole('button', { name: 'Match slot 1' })).toHaveProperty('disabled', viewer === 0);
    }
    // The exposed top keeps seat one's attempt consumed. A new discard must unlock it.
    await discard(game, 1);
    expect(hand(0, 1).getByRole('button', { name: 'Match slot 1' })).toBeEnabled();
  } finally {
    await close();
  }
}, 15000);

it('a competing match rejects one stale request privately and unlocks a retry without advancing twice', async () => {
  const game = await connectedGame({ draws: [1, 6] });
  const { sockets, views, io, hand, query, button, gameState, user, expectTurn, close } = game;
  try {
    await discard(game, 0);
    // Hold seat two's first request until seat one removes the same card. Both hit the real handler.
    let release;
    io.sockets.sockets.get(sockets[1].id).use(([event], next) => {
      if (event === 'attemptMatch' && !release) release = next;
      else next();
    });
    const sent = [];
    sockets[1].onAnyOutgoing(event => sent.push(event));
    const contested = hand(1, 1).getByRole('button', { name: 'Match slot 1' });
    fireEvent.click(contested);
    fireEvent.click(contested);
    fireEvent.click(button(1, 'Draw from deck'));
    await waitFor(() => expect(release).toBeTypeOf('function'));
    expect(sent).toEqual(['attemptMatch']);
    expect(button(1, 'Draw from deck')).toBeDisabled();
    await user.click(hand(0, 1).getByRole('button', { name: 'Match slot 1' }));
    await waitFor(() => expect(query(1).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[27]));
    expect(button(1, 'Draw from deck')).toBeDisabled();
    release();
    expect(await query(1).findByRole('alert')).toHaveTextContent('Choose an occupied hand slot');
    await expectTurn(1);
    for (const viewer of views.keys()) {
      expect(query(viewer).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[27]);
      if (viewer !== 1) expect(query(viewer).queryByRole('alert')).not.toBeInTheDocument();
    }
    expect(gameState.matchAttemptedBy.has(sockets[1].id)).toBe(false);
    // A valid retry against a different slot is wrong and incurs exactly one penalty.
    await user.click(hand(1, 2).getByRole('button', { name: 'Match slot 1' }));
    await waitFor(() => {
      for (const viewer of views.keys()) {
        expect(hand(viewer, 2).getByAltText('Slot 5, face down')).toHaveAttribute('src', CARD_BACK_IMAGE);
      }
    });
    expect(sent).toEqual(['attemptMatch', 'attemptMatch']);
    expect(gameState.players[1].hand).toHaveLength(5);
    expect(query(1).queryByRole('alert')).not.toBeInTheDocument();
    await expectTurn(1);
  } finally {
    await close();
  }
}, 15000);
