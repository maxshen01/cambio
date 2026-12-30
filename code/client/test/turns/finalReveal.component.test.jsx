// Control local presentation independently of the server's final matching clock.
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CARD_IMAGES } from '../../../shared/cardCatalog.js';
import { App } from '../../src/App.jsx';
import { FakeSocket } from '../helpers/fakeSocket.js';
import { cards, players } from '../helpers/powerClient.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const result = {
  phase: 'roundOver', cambioCalledBy: 'p1', winners: ['p2'],
  players: players.map(summary => ({
    summary: { ...summary, isReady: false },
    hand: summary.seatId === 2 ? [] : [{
      playerId: summary.playerId, handSlotId: 3, faceUp: true, cardId: summary.seatId,
    }],
  })),
  scores: players.map(({ playerId, seatId }) => ({
    playerId, score: seatId === 2 ? 0 : seatId, cardCount: seatId === 2 ? 0 : 1,
  })),
  discardTop: { cardId: 4 }, turnPlayerId: null, turnStep: null, drawnFrom: null, drawnCard: null,
  powerPrompt: null, matchStage: null, giftPrompt: null, matchingAllowed: false, finalMatchGraceActive: false,
};

async function finalBoard() {
  const socket = new FakeSocket();
  const view = render(<StrictMode><App socket={socket} /></StrictMode>);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Player 1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Join table' }));
  act(() => {
    socket.receive('playerJoined', { players });
    socket.emissions[0].ack({ ok: true, playerId: 'p1', seatId: 1 });
    socket.receive('dealComplete', { dealId: 1, cards });
    socket.receive('turnChanged', { playerId: 'p1' });
    socket.receive('cambioCalled', { playerId: 'p1' });
    socket.receive('turnChanged', { playerId: 'p4' });
    socket.receive('discardPileUpdated', { top: result.discardTop });
  });
  await screen.findByAltText('Discard pile');
  vi.useFakeTimers();
  act(() => socket.receive('finalMatchGraceStarted', { durationMs: 3000 }));
  return { socket, ...view };
}

it('replaces pending match faces, keeps slots in place and ignores late gameplay and duplicate results', async () => {
  const { socket, container } = await finalBoard();
  const slots = [...container.querySelectorAll('.setup-hand__slot')];
  const seats = [...container.querySelectorAll('.setup-player')].map(seat => seat.className);
  fireEvent.click(screen.getAllByRole('button', { name: 'Match slot 1' })[0]);
  expect(socket.emissions.at(-1).event).toBe('attemptMatch');
  const flip = { playerId: 'p1', handSlotId: 1, faceUp: true, cardId: 12 };
  act(() => socket.receive('flipCard', flip));
  expect(container.querySelector('.setup-card--match-flip')).toBeInTheDocument();
  act(() => socket.receive('roundOver', result));
  const board = screen.getByRole('region', { name: 'Final hands' });
  expect(board).toHaveAttribute('data-reveal', 'flipping');
  expect(board.querySelectorAll('.final-flip')).toHaveLength(3);
  for (const animation of board.querySelectorAll('.final-flip')) {
    expect(animation).toHaveStyle({ animationDuration: '600ms' });
  }
  expect([...board.querySelectorAll('.setup-player')].map(seat => seat.className)).toEqual(seats);
  expect(board.querySelector('button, .setup-piles, .advice-panel, .setup-card--match-flip')).toBeNull();
  expect(slots[0]).toBeEmptyDOMElement();
  expect(slots[2].querySelector('img[alt="Slot 3, face up"]')).toHaveAttribute('src', CARD_IMAGES[1]);
  expect(board.querySelector('[aria-label="Seat 2"] img')).toBeNull();
  act(() => {
    vi.advanceTimersByTime(599);
    socket.receive('roundOver', structuredClone(result));
    socket.receive('gameOver', { winners: result.winners });
    socket.receive('turnChanged', { playerId: 'p3' });
    socket.receive('flipCard', flip);
    socket.receive('penaltyCardDrawn', { target: { playerId: 'p1', handSlotId: 1 } });
    socket.reject({ code: 'MATCH_NOT_AVAILABLE', message: 'Late rejection' });
  });
  expect(board).toHaveAttribute('data-reveal', 'flipping');
  act(() => vi.advanceTimersByTime(1));
  expect(board).toHaveAttribute('data-reveal', 'inspecting');
  expect(board.querySelector('.final-flip')).toBeNull();
  act(() => vi.advanceTimersByTime(499));
  expect(board).toHaveAttribute('data-reveal', 'inspecting');
  expect(screen.queryByRole('table')).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(board).toHaveAttribute('data-reveal', 'complete');
  const panel = screen.getByRole('region', { name: 'Game results' });
  expect(within(panel).getByRole('heading')).toHaveTextContent('Player 2 wins!');
  expect(panel).toHaveTextContent('Empty hand');
  expect(panel).toHaveTextContent('Player 1 called Cambio');
  expect(within(panel).getByRole('rowheader', { name: 'Player 1 (You)' })).toBeVisible();
  act(() => socket.receive('roundOver', structuredClone(result)));
  fireEvent.keyDown(panel, { key: 'Escape' });
  fireEvent.click(document.body);
  act(() => vi.advanceTimersByTime(10000));
  expect(screen.getByRole('region', { name: 'Game results' })).toBe(panel);
  expect(socket.connected).toBe(true);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(board.querySelectorAll('img')).toHaveLength(3);
  expect(slots[0]).toBeEmptyDOMElement();
  expect(slots[2].querySelector('img')).toHaveAttribute('src', CARD_IMAGES[1]);
  expect(within(panel).getByRole('button', { name: 'Ready Up' })).toBeEnabled();
  act(() => socket.receive('dealComplete', { dealId: 2, cards }));
  expect(panel).not.toBeInTheDocument();
  expect(screen.getByAltText('Deck')).toBeVisible();
});

it('skips both the flip and inspection delay for reduced motion', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { socket, container } = await finalBoard();
  act(() => socket.receive('roundOver', result));
  expect(screen.getByRole('region', { name: 'Final hands' })).toHaveAttribute('data-reveal', 'complete');
  expect(container.querySelector('.final-flip')).toBeNull();
  expect(screen.getAllByAltText(/face up/)).toHaveLength(3);
  expect(screen.getByRole('table', { name: 'Final standings' })).toBeVisible();
});

it('shows both negative winning hands, uses shared places and breaks score ties by card count', async () => {
  const { socket } = await finalBoard();
  const tied = structuredClone(result);
  tied.winners = ['p2', 'p4'];
  const hands = [[38, 53], [25], [1], [38]];
  tied.players.forEach((player, index) => {
    player.hand = hands[index].map((cardId, slot) => ({
      playerId: player.summary.playerId, handSlotId: slot + 1, faceUp: true, cardId,
    }));
    Object.assign(tied.scores[index], { score: index === 2 ? 1 : -2, cardCount: player.hand.length });
  });
  act(() => socket.receive('roundOver', tied));
  act(() => vi.advanceTimersByTime(1100));
  const panel = screen.getByRole('region', { name: 'Game results' });
  expect(within(panel).getByRole('heading')).toHaveTextContent('Player 2 and Player 4 share the win!');
  expect(within(panel).getAllByText('Winner')).toHaveLength(2);
  const handsShown = within(panel).getAllByRole('figure');
  expect(handsShown).toHaveLength(2);
  expect(within(handsShown[0]).getByRole('img', { name: 'queen of diamonds' })).toHaveAttribute('src', CARD_IMAGES[25]);
  expect(within(handsShown[1]).getByRole('img', { name: 'queen of hearts' })).toHaveAttribute('src', CARD_IMAGES[38]);
  const rows = within(panel).getAllByRole('row').slice(1);
  expect(rows.map(row => [...row.cells].map(cell => cell.textContent))).toEqual([
    ['1', 'Player 2 Winner', '1', '-2'], ['1', 'Player 4 Winner', '1', '-2'],
    ['3', 'Player 1 (You)', '2', '-2'], ['4', 'Player 3', '1', '1'],
  ]);
  expect(screen.queryByAltText('Deck')).toBeNull();
  expect(screen.queryByAltText('Discard pile')).toBeNull();
});

it('keeps long names and both physical copies of a winning card', async () => {
  const { socket } = await finalBoard();
  const single = structuredClone(result);
  const name = 'AlexandriaWinterwood';
  single.players[0].summary.displayName = name;
  single.players[0].hand = [3, 8].map(handSlotId => ({
    playerId: 'p1', handSlotId, faceUp: true, cardId: 38,
  }));
  single.winners = ['p1'];
  Object.assign(single.scores[0], { score: -4, cardCount: 2 });
  act(() => socket.receive('roundOver', single));
  act(() => vi.advanceTimersByTime(1100));
  const panel = screen.getByRole('region', { name: 'Game results' });
  expect(within(panel).getByRole('heading')).toHaveTextContent(`${name} wins!`);
  expect(within(panel).getByRole('rowheader', { name: `${name} (You) Winner` })).toBeVisible();
  expect(within(panel).getAllByAltText('queen of hearts')).toHaveLength(2);
  expect(panel).toHaveTextContent(`${name} called Cambio`);
});

it('keeps all original hands and four separate eight-card winning hands for a full tie', async () => {
  const { socket, container } = await finalBoard();
  const tied = structuredClone(result);
  tied.winners = players.map(player => player.playerId);
  // Each suit has two physical copies. Use the first eight ranks of each suit.
  tied.players.forEach(({ summary }, index) => {
    tied.players[index].hand = Array.from({ length: 8 }, (_, slot) => ({
      playerId: summary.playerId, handSlotId: slot + 1, faceUp: true, cardId: index * 13 + slot + 1,
    }));
    Object.assign(tied.scores[index], { score: 36, cardCount: 8 });
  });
  act(() => socket.receive('roundOver', tied));
  act(() => vi.advanceTimersByTime(1100));
  expect(container.querySelectorAll('.setup-players img')).toHaveLength(32);
  const hands = screen.getAllByRole('figure');
  expect(hands).toHaveLength(4);
  for (const hand of hands) expect(hand.querySelectorAll('img')).toHaveLength(8);
  expect(screen.getAllByText('Winner')).toHaveLength(4);
});

for (const action of ['disconnect', 'deal', 'unmount']) {
  it(`cancels the reveal on ${action}`, async () => {
    const { socket, container, unmount } = await finalBoard();
    act(() => socket.receive('roundOver', result));
    expect(container.querySelector('.final-flip')).toBeInTheDocument();
    act(() => {
      if (action === 'disconnect') socket.disconnect();
      else if (action === 'deal') socket.receive('dealComplete', { dealId: 2, cards });
      else unmount();
    });
    expect(container.querySelector('[data-reveal], .final-flip')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.queryByRole('region', { name: 'Final hands' })).toBeNull();
  });
}

it('keeps results through four ready notices and locks each button until its reply', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { socket } = await finalBoard();
  act(() => socket.receive('roundOver', result));
  const panel = screen.getByRole('region', { name: 'Game results' });
  const ready = within(panel).getByRole('button', { name: 'Ready Up' });
  const standings = screen.getByRole('table').textContent;
  fireEvent.click(ready);
  fireEvent.click(ready);
  expect(socket.emissions.filter(item => item.event === 'ready')).toHaveLength(1);
  expect(ready).toBeDisabled();
  expect(panel).toHaveTextContent('0/4 ready');
  act(() => socket.receive('playerReady', { playerId: 'p1' }));
  const undo = within(panel).getByRole('button', { name: 'Unready' });
  expect(undo).toBeDisabled();
  act(() => socket.emissions.at(-1).ack({ ok: true }));
  fireEvent.click(undo);
  expect(socket.emissions.at(-1).event).toBe('unready');
  expect(undo).toBeDisabled();
  act(() => socket.reject({ code: 'READY_NOT_AVAILABLE', message: 'Try again' }));
  expect(undo).toBeEnabled();
  expect(panel).toHaveTextContent('1/4 ready');
  act(() => {
    for (const playerId of ['p2', 'p3', 'p4']) socket.receive('playerReady', { playerId });
  });
  expect(undo).toBeDisabled();
  expect(panel).toHaveTextContent('4/4 ready');
  expect(screen.getByRole('table').textContent).toBe(standings);
  expect(screen.getAllByAltText(/face up/)).toHaveLength(3);
  expect(screen.queryByAltText('Deck')).toBeNull();
  act(() => socket.receive('dealComplete', { dealId: 2, cards }));
  expect(panel).not.toBeInTheDocument();
  expect(screen.getByAltText('Deck')).toBeVisible();
});

it('a delayed rematch reply cannot unlock the next confirmation or replay a deal', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { socket } = await finalBoard();
  act(() => socket.receive('roundOver', result));
  fireEvent.click(screen.getByRole('button', { name: 'Ready Up' }));
  const rematch = socket.emissions.at(-1);
  const deal = { dealId: 2, cards: cards.map(card => (
    card.playerId === 'p1' && [2, 4].includes(card.handSlotId)
      ? { ...card, cardId: card.handSlotId, faceUp: true } : card
  )) };
  act(() => {
    socket.receive('playerReady', { playerId: 'p1' });
    socket.receive('dealComplete', deal);
  });
  const memorize = screen.getByRole('button', { name: 'Ready Up' });
  expect(memorize).toBeDisabled();
  expect(screen.getAllByAltText(/face up/)).toHaveLength(2);
  act(() => rematch.ack({ ok: true }));
  fireEvent.click(memorize);
  expect(socket.emissions.at(-1).payload).toEqual({ dealId: 2 });
  act(() => {
    rematch.ack({ ok: true });
    socket.receive('playerReady', { playerId: 'p1' });
    socket.accept();
    socket.receive('dealComplete', deal);
  });
  expect(memorize).toBeDisabled();
  expect(screen.queryAllByAltText(/face up/)).toHaveLength(0);
});
