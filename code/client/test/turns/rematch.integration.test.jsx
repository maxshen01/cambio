// Play consecutive games on the same four connections.
import { act, fireEvent, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { connectedGame } from '../helpers/connectedGame.jsx';

async function finishGame({ button, views, query, expectTurn }) {
  fireEvent.click(button(0, 'Call Cambio'));
  await waitFor(() => expect(button(0, 'Draw from deck')).toBeEnabled());
  for (const index of views.keys()) {
    fireEvent.click(button(index, 'Draw from deck'));
    await waitFor(() => expect(button(index, 'Discard drawn card')).toBeEnabled());
    fireEvent.click(button(index, 'Discard drawn card'));
    if (index < 3) await expectTurn(index + 1);
  }
  for (const index of views.keys()) {
    await query(index).findByText('0/4 ready', {}, { timeout: 4000 });
  }
}

it('readies, withdraws and plays again twice with separate private deals and memorization', async () => {
  const game = await connectedGame({ draws: [1, 2, 3, 4], finalMatchGraceMs: 150 });
  const { sockets, views, hand, button, query, gameState, expectTurn } = game;
  const ids = sockets.map(socket => socket.id);
  const deals = sockets.map(() => []);
  sockets.forEach((socket, index) => socket.on('dealComplete', deal => deals[index].push(deal)));
  try {
    for (const round of [1, 2]) {
      await finishGame(game);
      fireEvent.click(button(0, 'Ready Up'));
      for (const index of views.keys()) {
        await query(index).findByText('1/4 ready');
        expect(hand(index, 1).getByText('Ready')).toBeInTheDocument();
        expect(query(index).getAllByAltText(/face up/)).toHaveLength(16);
      }
      await waitFor(() => expect(button(0, 'Unready')).toBeEnabled());
      fireEvent.click(button(0, 'Unready'));
      for (const index of views.keys()) await query(index).findByText('0/4 ready');
      await waitFor(() => expect(button(0, 'Ready Up')).toBeEnabled());
      for (const index of views.keys()) fireEvent.click(button(index, 'Ready Up'));
      for (const index of views.keys()) {
        await query(index).findByRole('region', { name: 'Memorization board' });
        await waitFor(() => expect(button(index, 'Ready Up')).toBeEnabled());
        expect(query(index).queryByRole('table')).toBeNull();
        expect(query(index).getByAltText('Deck')).toBeVisible();
        expect(query(index).getAllByAltText(/face up/)).toHaveLength(2);
        expect(deals[index]).toHaveLength(round);
        const visible = deals[index].at(-1).cards.filter(card => 'cardId' in card);
        expect(visible.map(card => [card.playerId, card.handSlotId])).toEqual([[ids[index], 2], [ids[index], 4]]);
      }
      expect(gameState.finalMatchGraceMs).toBe(150);
      expect(sockets.map(socket => socket.id)).toEqual(ids);
      for (const index of [0, 1, 2]) fireEvent.click(button(index, 'Ready Up'));
      await waitFor(() => expect(query(3).getAllByText('Ready')).toHaveLength(3));
      expect(gameState.turn).toBeNull();
      fireEvent.click(button(3, 'Ready Up'));
      await expectTurn(0);
    }

    await finishGame(game);
    fireEvent.click(button(0, 'Ready Up'));
    await query(1).findByText('1/4 ready');
    act(() => sockets[0].disconnect());
    await query(1).findByText('0/4 ready');
    expect(hand(1, 1).getByText('Disconnected')).toBeVisible();
    expect(hand(1, 1).getAllByAltText(/face up/)).toHaveLength(4);
    expect(query(1).getByRole('table')).toBeVisible();
  } finally {
    await game.close();
  }
}, 30000);
