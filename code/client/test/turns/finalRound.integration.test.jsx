// IT-10 and IT-11 through the concealed ending, including a late gift and recovery.
import { act, fireEvent, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';

it('all four boards follow three final turns and stop before the caller', async () => {
  const { gameState, user, views, sockets, button, hand, query, drawPower, expectTurn, close } =
    await connectedGame({ draws: [1, 2, 7, 3] }); // The gift recipient takes the 2 as a penalty.
  try {
    const events = sockets.map(() => []);
    sockets.forEach((socket, index) => socket.onAny((event, payload) => {
      if (['turnChanged', 'finalMatchGraceStarted', 'roundOver', 'gameOver'].includes(event)) events[index].push([event, payload]);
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
        expect(view.container.querySelector('[aria-current], .seat__readiness')).toBeNull();
        expect(query(index).getByText('1 second to match the top discard.')).toBeVisible();
        expect(query(index).getByRole('timer')).toBeVisible();
        expect(view.container.querySelector('button[data-card-action="match"]:enabled')).toBeEnabled();
        expect(view.container.querySelector('button:enabled:not([data-card-action="match"])')).toBeNull();
        expect(query(index).queryByAltText(/Drawn card/)).not.toBeInTheDocument();
      }
    });
    expect(gameState.turn).toBeNull();
    expect(gameState.turnStep).toBeNull();
    await waitFor(() => {
      for (const [index, view] of views.entries()) {
        expect(query(index).getByText('Final matching complete')).toBeVisible();
        expect(query(index).queryByRole('timer')).toBeNull();
        expect(view.container.querySelector('button:enabled')).toBeNull();
        expect(query(index).getAllByAltText(/face down/)).toHaveLength(16);
        expect(events[index]).toHaveLength(4);
      }
    }, { timeout: 3000 });
    act(() => sockets[3].disconnect());
    await waitFor(() => {
      for (const index of [0, 1, 2]) {
        expect(button(index, 'Ready Up')).toBeEnabled();
        expect(query(index).queryByText('Final matching complete')).toBeNull();
      }
    });
    expect(gameState.finalMatchGraceDeadline).toBeNull();
  } finally {
    await close();
  }
}, 20000);

it('settles a final gift after expiry and rejects a late attempt privately', async () => {
  const { gameState, views, button, hand, query, expectTurn, close } =
    await connectedGame({ draws: [2, 3, 4, 5, 6, 1], finalMatchGraceMs: 3000 });
  try {
    fireEvent.click(button(0, 'Call Cambio'));
    await waitFor(() => expect(button(0, 'Draw from deck')).toBeEnabled());
    for (const index of views.keys()) {
      fireEvent.click(button(index, 'Draw from deck'));
      await waitFor(() => expect(button(index, 'Discard drawn card')).toBeEnabled());
      fireEvent.click(button(index, 'Discard drawn card'));
      if (index < 3) await expectTurn(index + 1);
    }
    for (const index of views.keys()) {
      expect(await query(index).findByText('3 seconds to match the top discard.')).toBeVisible();
    }
    const match = index => hand(index, 2).getByRole('button', { name: 'Match slot 1' });
    fireEvent.click(match(0));
    await waitFor(() => expect(button(0, 'Give slot 1')).toBeEnabled());
    expect(query(0).getByRole('timer')).toBeVisible();
    fireEvent.click(hand(2, 1).getByRole('button', { name: 'Match slot 2' }));
    await query(2).findByText(/Incorrect match/);
    expect(gameState.players[2].hand).toHaveLength(5);
    expect(gameState.pendingMatch.stage).toBe('awaitingGift');

    // Simulate transport delay by putting the server past its deadline before the local timer.
    gameState.finalMatchGraceDeadline = Date.now() - 1;
    fireEvent.click(hand(3, 1).getByRole('button', { name: 'Match slot 3' }));
    expect(await query(3).findByRole('alert')).toHaveTextContent(/Matching is not available/);
    expect(views[3].container.querySelector('[data-card-action="match"]:enabled')).toBeNull();
    expect(gameState.matchAttemptedBy.size).toBe(2);
    for (const index of [0, 1, 2]) expect(query(index).queryByRole('alert')).toBeNull();
    await waitFor(() => {
      for (const index of views.keys()) {
        expect(query(index).queryByRole('timer')).toBeNull();
        expect(query(index).queryByText('Final matching complete')).toBeNull();
        expect(views[index].container.querySelector('[data-card-action="match"]:enabled')).toBeNull();
      }
    }, { timeout: 4500 });
    expect(button(0, 'Give slot 1')).toBeEnabled();
    fireEvent.click(button(0, 'Give slot 1'));
    await waitFor(() => {
      for (const [index, view] of views.entries()) {
        expect(query(index).getByText('Final matching complete')).toBeVisible();
        expect(view.container.querySelector('button:enabled')).toBeNull();
        expect(hand(index, 2).getAllByAltText(/face down/)).toHaveLength(5);
        expect(query(index).queryByAltText(/face up/)).toBeNull();
      }
    });
    expect(gameState.pendingMatch).toBeNull();
    expect(gameState.winners).toEqual([]);
  } finally {
    await close();
  }
}, 20000);
