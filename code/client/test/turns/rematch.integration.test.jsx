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
      if (round === 2) {
        const [first, second] = deals[0];
        expect(second.dealId).toBeGreaterThan(first.dealId);
        const stale = await sockets[0].timeout(1500).emitWithAck('ready', { dealId: first.dealId });
        expect(stale).toMatchObject({ ok: false, error: { code: 'READY_NOT_AVAILABLE' } });
        expect(query(0).getAllByAltText(/face up/)).toHaveLength(2);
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

it('keeps original hands on three boards while a new occupant readies from the waiting table', async () => {
  const game = await connectedGame({ draws: [1, 2, 3, 4], finalMatchGraceMs: 150 });
  const { sockets, button, hand, query, addPlayer } = game;
  try {
    await finishGame(game);
    const scores = game.views.map((_, index) => query(index).getByRole('table').textContent);
    const faces = viewer => hand(viewer, 2).getAllByAltText(/face up/).map(card => card.src);
    const originalHand = faces(0);
    fireEvent.click(button(0, 'Ready Up'));
    await query(1).findByText('1/4 ready');
    act(() => sockets[1].disconnect());
    await hand(0, 2).findByText('Disconnected');
    const replacement = await addPlayer('Taylor');
    expect(query(replacement).getByText('1/4 ready')).toBeVisible();
    expect(query(replacement).queryByRole('table')).toBeNull();
    expect(query(replacement).queryByRole('img')).toBeNull();
    expect(query(replacement).queryByText('Player 2')).toBeNull();
    fireEvent.click(button(replacement, 'Ready Up'));
    for (const index of [0, 2, 3]) {
      await query(index).findByText('2/4 ready');
      expect(query(index).getByRole('table').textContent).toBe(scores[index]);
      expect(hand(index, 2).getByText('Player 2')).toBeVisible();
      expect(hand(index, 2).getByText('Disconnected')).toBeVisible();
      expect(hand(index, 2).getByText('Taylor')).toBeVisible();
      expect(hand(index, 2).getByText('Ready')).toBeInTheDocument();
      expect(faces(index)).toEqual(originalHand);
    }
    for (const index of [2, 3]) fireEvent.click(button(index, 'Ready Up'));
    const current = [0, replacement, 2, 3];
    for (const index of current) {
      await query(index).findByRole('region', { name: 'Memorization board' });
      await waitFor(() => expect(button(index, 'Ready Up')).toBeEnabled());
      expect(hand(index, 2).getByText('Taylor')).toBeVisible();
      expect(query(index).queryByText('Player 2')).toBeNull();
      expect(query(index).getAllByAltText(/face up/)).toHaveLength(2);
    }
    for (const index of current) fireEvent.click(button(index, 'Ready Up'));
    for (const index of current) await query(index).findByRole('region', { name: 'Playing board' });
  } finally {
    await game.close();
  }
}, 20000);

it('IT-10 shows two negative joint winners, jokers and the losing seats in the right order', async () => {
  const game = await connectedGame({
    hands: [[25, 38, 53, 54], [26, 39, 1, 1], [25, 38, 53, 54], [7, 8, 9, 10]],
    draws: [3, 4, 5, 6], finalMatchGraceMs: 150,
  });
  try {
    await finishGame(game);
    for (const index of game.views.keys()) {
      const board = game.query(index);
      expect(board.getByRole('heading', { name: 'Player 1 and Player 3 share the win!' })).toBeVisible();
      const standings = board.getAllByRole('row').slice(1);
      expect(standings.map(row => row.cells[3].textContent)).toEqual(['-4', '-4', '0', '34']);
      expect(standings.map(row => row.cells[0].textContent)).toEqual(['1', '1', '3', '4']);
      expect(board.getAllByRole('figure')).toHaveLength(2);
    }
  } finally {
    await game.close();
  }
}, 15000);
