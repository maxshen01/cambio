// IT-10 through the last final turn, including a gift, power and discard replacement.
import { waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';

it('all four boards follow three final turns and stop before the caller', async () => {
  const { gameState, user, views, sockets, button, hand, query, drawPower, expectTurn, close } =
    await connectedGame({ draws: [1, 2, 7, 3] }); // The gift recipient takes the 2 as a penalty.
  try {
    const events = sockets.map(() => []);
    sockets.forEach((socket, index) => socket.onAny((event, payload) => {
      if (event === 'turnChanged' || event === 'finalMatchGraceStarted') events[index].push([event, payload]);
    }));
    await user.click(button(0, 'Call Cambio'));
    await waitFor(() => expect(button(0, 'Draw from deck')).toBeEnabled());
    await user.click(button(0, 'Draw from deck'));
    await waitFor(() => expect(button(0, 'Discard drawn card')).toBeEnabled());
    await user.click(button(0, 'Discard drawn card'));
    await expectTurn(1);
    expect(gameState.phase).toBe('finalRound');

    await user.click(hand(1, 1).getByRole('button', { name: 'Match slot 1' }));
    await waitFor(() => expect(button(1, 'Give slot 1')).toBeEnabled());
    expect(button(1, 'Draw from deck')).toBeDisabled();
    await user.click(button(1, 'Give slot 1'));
    await expectTurn(1);
    await drawPower(1);
    await user.click(button(1, "Don't use"));
    await expectTurn(2);

    await user.click(button(2, 'Draw from discard'));
    await waitFor(() => expect(button(2, 'Replace slot 1 with drawn card')).toBeEnabled());
    await user.click(button(2, 'Replace slot 1 with drawn card'));
    await expectTurn(3);
    await user.click(button(3, 'Draw from deck'));
    await waitFor(() => expect(button(3, 'Discard drawn card')).toBeEnabled());
    await user.click(button(3, 'Discard drawn card'));

    await waitFor(() => {
      for (const [index, view] of views.entries()) {
        expect(events[index]).toEqual([
          ...sockets.slice(1).map(socket => ['turnChanged', { playerId: socket.id }]),
          ['finalMatchGraceStarted', { durationMs: 1000 }],
        ]);
        expect(query(index).getByRole('region', { name: 'Playing board' })).toBeVisible();
        expect(view.container.querySelector('[aria-current], .seat__readiness, button:enabled')).toBeNull();
        expect(query(index).queryByAltText(/Drawn card/)).not.toBeInTheDocument();
      }
    });
    expect(gameState.turn).toBeNull();
    expect(gameState.turnStep).toBeNull();
  } finally {
    await close();
  }
}, 20000);
