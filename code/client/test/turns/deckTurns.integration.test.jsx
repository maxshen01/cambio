// Four real clients exercise private/public draws and ordinary resolutions under jsdom.
import { act, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';
import { CARD_BACK_IMAGE, CARD_IMAGES } from '../../../shared/cardCatalog.js';

it('IT-02/IT-03: plays private deck and public discard turns through all four boards', async () => {
  const { gameState, user, query, expectTurn, close, sockets, drawPower } = await connectedGame({ draws: [6, 7, 3] });
  try {
    await user.click(query(0).getByRole('button', { name: 'Draw from deck' }));
    for (let index = 0; index < 4; index++) {
      const image = await query(index).findByRole('img', { name: `Drawn card for Player 1, face ${index === 0 ? 'up' : 'down'}` });
      expect(image).toHaveAttribute('src', index === 0 ? CARD_IMAGES[6] : CARD_BACK_IMAGE);
      expect(query(index).getByRole('button', { name: 'Draw from deck' })).toBeDisabled();
      if (index !== 0) expect(query(index).getByRole('button', { name: 'Discard drawn card' })).toBeDisabled();
    }
    await user.click(query(0).getByRole('button', { name: 'Discard drawn card' }));
    for (let index = 0; index < 4; index++) {
      await waitFor(() => expect(query(index).getByRole('listitem', { name: 'Seat 2' })).toHaveAttribute('aria-current', 'true'));
      expect(query(index).getByRole('img', { name: 'Discard pile' })).toHaveAttribute('src', CARD_IMAGES[6]);
      expect(query(index).queryByRole('img', { name: /Drawn card/ })).not.toBeInTheDocument();
      expect(query(index).getByRole('button', { name: 'Draw from discard' })).toHaveProperty('disabled', index !== 1);
      expect(query(index).queryByText(/Use power|Don't use/)).not.toBeInTheDocument();
    }
    // First pick up the sole discard. A later powered replacement creates a second discard.
    async function pickUp(ownerIndex) {
      const top = gameState.discardPile.cards.at(-1);
      const older = gameState.discardPile.cards.at(-2);
      const replaced = gameState.players[ownerIndex].hand[0].card;
      const discardButton = query(ownerIndex).getByRole('button', { name: 'Draw from discard' });
      expect(discardButton).toBeEnabled();
      await user.click(discardButton);
      for (let index = 0; index < 4; index++) {
        const held = await query(index).findByRole('img', { name: `Drawn card for Player ${ownerIndex + 1}, face up` });
        expect(held).toHaveAttribute('src', CARD_IMAGES[top.cardId]);
        await waitFor(() => {
          if (older) expect(query(index).getByRole('img', { name: 'Discard pile' })).toHaveAttribute('src', CARD_IMAGES[older.cardId]);
          else expect(query(index).queryByRole('img', { name: 'Discard pile' })).not.toBeInTheDocument();
        });
        // The pending display must survive the older-top update for every recipient.
        expect(held).toBeInTheDocument();
        expect(query(index).getByRole('button', { name: 'Discard drawn card' })).toBeDisabled();
        expect(query(index).getByRole('button', { name: 'Draw from deck' })).toBeDisabled();
        if (older) expect(query(index).getByRole('button', { name: 'Draw from discard' })).toBeDisabled();
      }
      const slot = query(ownerIndex).getByRole('button', { name: 'Replace slot 1 with drawn card' });
      expect(slot).toBeEnabled();
      await user.click(slot);
      const nextSeat = (ownerIndex + 1) % 4 + 1;
      for (let index = 0; index < 4; index++) {
        await waitFor(() => expect(query(index).getByRole('listitem', { name: `Seat ${nextSeat}` })).toHaveAttribute('aria-current', 'true'));
        expect(query(index).queryByRole('img', { name: /Drawn card/ })).not.toBeInTheDocument();
        expect(query(index).getByRole('img', { name: 'Discard pile' })).toHaveAttribute('src', CARD_IMAGES[replaced.cardId]);
        expect(query(index).getByRole('button', { name: 'Draw from discard' })).toHaveProperty('disabled', index !== (ownerIndex + 1) % 4);
        const hand = within(query(index).getByRole('listitem', { name: `Seat ${ownerIndex + 1}` }));
        expect(hand.getByRole('img', { name: 'Slot 1, face down' })).toHaveAttribute('src', CARD_BACK_IMAGE);
      }
      expect(gameState.players[ownerIndex].hand[0].card).toBe(top);
    }
    await expectTurn(1);
    await pickUp(1);
    await expectTurn(2);

    const displaced = gameState.players[2].hand[1].card;
    const drawn = await drawPower(2);
    await user.click(query(2).getByRole('button', { name: 'Replace slot 2 with drawn card' }));
    for (let index = 0; index < 4; index++) {
      await waitFor(() => expect(query(index).getByRole('listitem', { name: 'Seat 4' })).toHaveAttribute('aria-current', 'true'));
      expect(query(index).getByRole('img', { name: 'Discard pile' })).toHaveAttribute('src', CARD_IMAGES[displaced.cardId]);
      expect(query(index).queryByRole('img', { name: /Drawn card/ })).not.toBeInTheDocument();
      const player3 = within(query(index).getByRole('listitem', { name: 'Seat 3' }));
      expect(player3.getByRole('img', { name: 'Slot 2, face down' })).toHaveAttribute('src', CARD_BACK_IMAGE);
    }
    expect(gameState.players[2].hand[1].card).toBe(drawn);
    await expectTurn(3);
    await pickUp(3);
    await expectTurn(0);
    // Connection loss while holding a private card remains terminal for that local tab.
    await user.click(query(0).getByRole('button', { name: 'Draw from deck' }));
    await query(0).findByRole('img', { name: 'Drawn card for Player 1, face up' });
    act(() => sockets[0].disconnect());
    await waitFor(() => expect(query(0).getByRole('button', { name: 'Reload to rejoin' })).toBeEnabled());
    expect(query(0).queryByRole('img')).not.toBeInTheDocument();
  } finally {
    await close();
  }
}, 15000);
