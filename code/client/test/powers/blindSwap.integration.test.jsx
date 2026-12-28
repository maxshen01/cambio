// Four connected boards exercise Jack selection, hidden swaps, and both Skip stages.
import { waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';
import { CARD_BACK_IMAGE, CARD_IMAGES } from '../../../shared/cardCatalog.js';

it('four boards complete own/opponent and opponent/opponent blind swaps, then Skip before and after activation', async () => {
  const { gameState, user, query, drawPower, expectTurn, close, views } = await connectedGame({ draws: [11, 24, 37, 50] });
  try {
    for (const owner of [0, 1, 2, 3]) {
      const held = await drawPower(owner);
      if (owner !== 2) {
        await user.click(query(owner).getByRole('button', { name: 'Use', exact: true }));
        await waitFor(() => expect(query(owner).getAllByRole('button', { name: /^(Peek at|Swap) slot/ })[0]).toBeEnabled());
        for (let viewer = 0; viewer < 4; viewer++) {
          const image = await query(viewer).findByRole('img', { name: `Drawn card for Player ${owner + 1}, face up` });
          expect(image).toHaveAttribute('src', CARD_IMAGES[held.cardId]);
          if (viewer !== owner) expect(query(viewer).queryByRole('complementary')).not.toBeInTheDocument();
        }
      }
      if (owner < 2) {
        // Turn one swaps own/opponent; turn two swaps two opponents of that owner.
        const a = gameState.players[0].hand[0].card;
        const b = gameState.players[2].hand[0].card;
        for (const seat of [1, 3]) {
          const hand = within(query(owner).getByRole('listitem', { name: `Seat ${seat}` }));
          await user.click(hand.getByRole('button', { name: 'Swap slot 1' }));
        }
        for (let viewer = 0; viewer < 4; viewer++) {
          if (viewer !== owner) expect(views[viewer].container.querySelector('.setup-hand__slot--selected')).toBeNull();
        }

        await waitFor(() => expect(gameState.players[0].hand[0].card).toBe(b));
        expect(gameState.players[2].hand[0].card).toBe(a);
      } else await user.click(query(owner).getByRole('button', { name: "Don't use" }));
      await expectTurn((owner + 1) % 4);
      expect(gameState.discardPile.cards.at(-1)).toBe(held);
      for (const viewer of views.keys()) {
        expect(views[viewer].container.querySelector('.setup-hand__slot--selected')).toBeNull();
        for (const image of views[viewer].container.querySelectorAll('.setup-hand .setup-card')) expect(image).toHaveAttribute('src', CARD_BACK_IMAGE);
      }
      expect(gameState.pendingPower).toBeNull();
    }
  } finally {
    await close();
  }
}, 20000);
