// Use the same four draws as the manual checkpoint, starting with a caller-owned swap.
import { expect, it } from 'vitest';
import { waitFor } from '@testing-library/react';
import { connectedGame } from '../helpers/connectedGame.jsx';

it('the caller can finish a Jack swap and later be peeked at but never swapped', async () => {
  const { user, hand, button, drawPower, expectTurn, gameState, close } = await connectedGame({ draws: [11, 24, 12, 9] });
  const swap = (viewer, seat) => hand(viewer, seat).getByRole('button', { name: 'Swap slot 1' });
  async function activate(viewer) {
    await drawPower(viewer);
    await user.click(button(viewer, 'Use'));
  }
  async function selectLegalPair(viewer) {
    await waitFor(() => expect(swap(viewer, 2)).toBeEnabled());
    const caller = hand(viewer, 1);
    expect(caller.queryByRole('button', { name: /Swap slot/ })).not.toBeInTheDocument();
    await user.click(swap(viewer, 2));
    expect(caller.queryByRole('button', { name: /Swap slot/ })).not.toBeInTheDocument();
    await user.click(swap(viewer, 3));
  }
  try {
    await activate(0);
    await waitFor(() => expect(swap(0, 1)).toBeEnabled());
    await user.click(button(0, 'Call Cambio'));
    await waitFor(() => expect(swap(0, 1)).toBeEnabled());
    await user.click(swap(0, 1));
    await user.click(swap(0, 2));
    await expectTurn(1);
    await activate(1);
    await selectLegalPair(1);
    await expectTurn(2);
    for (const viewer of [2, 3]) {
      await activate(viewer);
      const caller = hand(viewer, 1);
      const peek = await caller.findByRole('button', { name: 'Peek at slot 1' });
      await waitFor(() => expect(peek).toBeEnabled());
      await user.click(peek);
      const finish = await caller.findByRole('button', { name: 'Finish peek at slot 1' });
      expect(caller.getByAltText('Slot 1, face up')).toBeVisible();
      await user.click(finish);
      if (viewer === 2) {
        await selectLegalPair(viewer);
        await expectTurn(3);
      }
    }
    await waitFor(() => expect(gameState.turn).toBeNull());
    await waitFor(() => expect(hand(3, 1).queryByAltText('Slot 1, face up')).not.toBeInTheDocument());
  } finally {
    await close();
  }
}, 20000);
