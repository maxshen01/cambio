// Four connected React boards exercise self/opponent-peek privacy and completion through UI actions.
import { waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';
import { CARD_BACK_IMAGE, CARD_IMAGES } from '../../../shared/cardCatalog.js';

it.each([7, 8, 9, 10])('%s: four boards activate, immediately select a peek, and Skip with private faces', async rank => {
  const { gameState, user, query, drawPower, expectTurn, close, views, sockets } = await connectedGame({ draws: [rank, rank + 13, rank + 39] });
  try {
    // Exercise a confirmed peek, Skip after activation, and Skip before activation.
    for (const owner of [0, 1, 2]) {
      const held = await drawPower(owner);
      if (owner === 0) {
        const targetSeat = rank < 9 ? 1 : 2;
        const target = gameState.players[targetSeat - 1].hand[1].card;
        await user.click(query(owner).getByRole('button', { name: 'Use drawn card power' }));
        await waitFor(() => expect(query(owner).getAllByRole('button', { name: /^(Peek at|Swap) slot/ })[0]).toBeEnabled());

        for (let index = 0; index < 4; index++) {
          const image = await query(index).findByRole('img', { name: 'Drawn card for Player 1, face up' });
          expect(image).toHaveAttribute('src', CARD_IMAGES[held.cardId]);
          expect(views[index].container.querySelector('.setup-hand__slot--peeked')).toBeNull();
        }
        expect(gameState.pendingPower?.stage).toBe('awaitingTargets');
        const targetHand = within(query(owner).getByRole('listitem', { name: 'Seat ' + targetSeat }));
        await user.click(targetHand.getByRole('button', { name: 'Peek at slot 2' }));
        for (let index = 1; index < 4; index++) expect(views[index].container.querySelector('.setup-hand__slot--selected')).toBeNull();

        await query(owner).findByRole('button', { name: /Finish peek at slot/ });
        for (let index = 0; index < 4; index++) {
          const hand = within(query(index).getByRole('listitem', { name: 'Seat ' + targetSeat }));
          const image = await hand.findByRole('img', { name: `Slot 2, face ${index === owner ? 'up' : 'down'}` });
          await waitFor(() => expect(image.closest('[data-slot]')).toHaveClass('setup-hand__slot--peeked'));
          expect(image).toHaveAttribute('src', index === owner ? CARD_IMAGES[target.cardId] : CARD_BACK_IMAGE);
          expect(query(index).getByRole('img', { name: 'Drawn card for Player 1, face up' })).toHaveAttribute('src', CARD_IMAGES[held.cardId]);
          if (index !== owner) {
            expect(query(index).queryByRole('complementary')).not.toBeInTheDocument();
            expect(query(index).queryByRole('alert')).not.toBeInTheDocument();
            expect(query(index).queryByRole('button', { name: /Finish peek at slot/ })).not.toBeInTheDocument();
          }
        }
        expect(gameState.turn).toBe(sockets[owner].id);
        expect(gameState.pendingPower?.stage).toBe('viewingPeek');
        await user.click(query(owner).getByRole('button', { name: /Finish peek at slot/ }));
      } else {
        if (owner === 1) {
          await user.click(query(owner).getByRole('button', { name: 'Use', exact: true }));
          await waitFor(() => expect(query(owner).getAllByRole('button', { name: /^(Peek at|Swap) slot/ })[0]).toBeEnabled());
          for (let index = 0; index < 4; index++) await query(index).findByRole('img', { name: 'Drawn card for Player 2, face up' });
        }
        await user.click(query(owner).getByRole('button', { name: "Don't use" }));
      }
      await expectTurn((owner + 1) % 4);
      expect(gameState.discardPile.cards.at(-1)).toBe(held);
      for (const index of views.keys()) {
        expect(views[index].container.querySelector('.setup-hand__slot--peeked')).toBeNull();
      }
      expect(gameState.pendingPower).toBeNull();
    }
  } finally {
    await close();
  }
}, 15000);
