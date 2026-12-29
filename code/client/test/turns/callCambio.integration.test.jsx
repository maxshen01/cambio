// Exercise the declaration on all four connected boards during unfinished actions.
import { waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';

it('announces Cambio on all boards without losing the first Jack target', async () => {
  const { user, button, hand, drawPower, query, gameState, expectTurn, close } = await connectedGame({ draws: [11] });
  try {
    for (let i = 0; i < 4; i++) expect(button(i, 'Call Cambio')).toHaveProperty('disabled', i !== 0);
    await drawPower(0);
    await user.click(button(0, 'Use'));
    const swap = seat => hand(0, seat).getByRole('button', { name: 'Swap slot 1' });
    await waitFor(() => expect(swap(1)).toBeEnabled());
    const first = gameState.players[0].hand[0].card;
    await user.click(swap(1));
    await user.click(button(0, 'Call Cambio'));
    for (let i = 0; i < 4; i++) {
      expect(await query(i).findByText('Player 1 called Cambio')).toBeVisible();
      expect(button(i, 'Call Cambio')).toBeDisabled();
    }
    expect(swap(1)).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(swap(2)).toBeEnabled());
    await user.click(swap(2));
    await expectTurn(1);
    expect(gameState.players[1].hand[0].card).toBe(first);
    expect(button(1, 'Call Cambio')).toBeDisabled();
  } finally {
    await close();
  }
}, 15000);

it('the current player can declare while giving a card and must still settle before drawing', async () => {
  const { user, button, hand, expectTurn, query, close } = await connectedGame({ draws: [1] });
  try {
    await user.click(button(0, 'Draw from deck'));
    await waitFor(() => expect(button(0, 'Discard drawn card')).toBeEnabled());
    await user.click(button(0, 'Discard drawn card'));
    await expectTurn(1);
    await user.click(hand(1, 1).getByRole('button', { name: 'Match slot 1' }));
    await waitFor(() => expect(button(1, 'Give slot 1')).toBeEnabled());
    await user.click(button(1, 'Call Cambio'));
    expect(await query(1).findByText('Player 2 called Cambio')).toBeVisible();
    expect(button(1, 'Draw from deck')).toBeDisabled();
    await waitFor(() => expect(button(1, 'Give slot 1')).toBeEnabled());
    await user.click(button(1, 'Give slot 1'));
    await expectTurn(1);
    expect(button(1, 'Call Cambio')).toBeDisabled();
  } finally {
    await close();
  }
}, 15000);
