// IT-06 runs normal gift settlement and a late result against four real clients.
import { act, fireEvent, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';
import { CARD_BACK_IMAGE, CARD_IMAGES } from '../../../shared/cardCatalog.js';

it.each([false, true])('an opponent match requires a gift and penalty before play resumes (delayed=%s)', async delayed => {
  const { sockets, views, query, hand, button, gameState, user, expectTurn, close } =
    await connectedGame({ starter: 3, draws: [5, 6] });
  try {
    await user.click(button(3, 'Draw from deck'));
    await waitFor(() => expect(button(3, 'Discard drawn card')).toBeEnabled());
    await user.click(button(3, 'Discard drawn card'));
    await expectTurn(0);
    const [matcher, recipient] = gameState.players;
    const gift = matcher.hand[0].card;
    const winner = recipient.hand[0].card;
    const penalty = gameState.deck.cards.at(-1);
    const target = hand(0, 2).getByRole('button', { name: 'Match slot 1' });

    if (delayed) {
      // Delay only the matcher's UI notification. Server processing and ack ordering stay real.
      const [receiveResult] = sockets[0].listeners('matchResult');
      sockets[0].off('matchResult', receiveResult);
      let notice;
      sockets[0].once('matchResult', result => { notice = result; });
      fireEvent.click(target);
      await hand(0, 2).findByAltText('Slot 1, face up');
      await waitFor(() => {
        expect(notice).toBeDefined();
        expect(hand(0, 2).getByAltText('Slot 1, face down')).toBeInTheDocument();
      }, { timeout: 3000 });
      expect(query(0).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[5]);
      sockets[0].on('matchResult', receiveResult);
      act(() => receiveResult(notice));
    } else {
      await user.click(target);
    }

    await waitFor(() => {
      expect(button(0, 'Give slot 1')).toBeEnabled();
      expect(button(0, 'Draw from deck')).toBeDisabled();
      for (const viewer of views.keys()) {
        expect(query(viewer).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[winner.cardId]);
        expect(hand(viewer, 2).queryByAltText(/^Slot 1,/)).not.toBeInTheDocument();
        if (delayed) expect(hand(viewer, 2).queryByAltText(/^Matched slot 1,/)).not.toBeInTheDocument();
        if (viewer !== 0) expect(query(viewer).queryByRole('button', { name: /Give slot/ })).not.toBeInTheDocument();
      }
    });
    expect(gameState.pendingMatch.stage).toBe('awaitingGift');
    await user.click(button(0, 'Give slot 1'));
    await expectTurn(0);
    expect(gameState.pendingMatch).toBeNull();
    expect(recipient.hand.find(slot => slot.handSlotId === 1).card).toBe(gift);
    expect(recipient.hand.find(slot => slot.handSlotId === 5).card).toBe(penalty);
    await waitFor(() => {
      for (const viewer of views.keys()) {
        expect(query(viewer).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[winner.cardId]);
        expect(hand(viewer, 1).queryByAltText(/^Slot 1,/)).not.toBeInTheDocument();
        expect(hand(viewer, 2).getAllByAltText(/face down/)).toHaveLength(5);
        for (const slot of [1, 5]) {
          expect(hand(viewer, 2).getByAltText('Slot ' + slot + ', face down')).toHaveAttribute('src', CARD_BACK_IMAGE);
        }
      }
    });
  } finally {
    await close();
  }
}, 15000);
