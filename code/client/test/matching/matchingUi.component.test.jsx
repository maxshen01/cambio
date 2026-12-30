// Board acceptance uses real client state/actions with server-controlled matching notifications.
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../../src/App.jsx';
import { FakeSocket } from '../helpers/fakeSocket.js';
import { players, cards } from '../helpers/powerClient.js';
import { CARD_BACK_IMAGE, CARD_IMAGES } from '../../../shared/cardCatalog.js';

afterEach(() => vi.useRealTimers());
const ref = (playerId = 'p2', handSlotId = 1) => ({ playerId, handSlotId });
const seat = number => within(screen.getByRole('listitem', { name: `Seat ${number}` }));
const requests = socket => socket.emissions.filter(item => item.event !== 'joinRoom');
function receiveMatch(socket, outcome = 'wrong', matcher = 'p1', target = ref(), giftRequired = false) {
  socket.receive('flipCard', { ...target, faceUp: true, cardId: 5 });
  socket.receive('matchResult', { target, whoFlipped: matcher, outcome, giftRequired,
    ...(outcome === 'won' ? { discardTop: { cardId: 5 } } : {}) });
}
async function board(localId = 'p1', source = null, offer = false) {
  const socket = new FakeSocket();
  const view = render(<StrictMode><App socket={socket} /></StrictMode>);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Player' } });
  fireEvent.click(screen.getByRole('button', { name: 'Join table' }));
  act(() => {
    socket.receive('playerJoined', { players });
    socket.emissions[0].ack({ ok: true, playerId: localId, seatId: Number(localId.slice(1)) });
    socket.receive('dealComplete', { dealId: 1, cards });
    socket.receive('turnChanged', { playerId: 'p1' });
    socket.receive('discardPileUpdated', { top: { cardId: 4 } });
    socket.receive('turnChanged', { playerId: 'p1' });
    if (source) {
      socket.receive('cardDrawn', { playerId: 'p1', source, faceUp: true, cardId: offer ? 7 : 6, availablePower: offer ? 'selfPeek' : null });
      if (source === 'discard') socket.receive('discardPileUpdated', { top: { cardId: 3 } });
    }
  });
  await seat(1).findByRole('img', { name: 'Slot 1, face down' });
  return { socket, ...view };
}

it('keeps a delayed gift actionable after the bar expires and waits for its penalty', async () => {
  const { socket } = await board();
  vi.useFakeTimers();
  act(() => {
    socket.receive('cambioCalled', { playerId: 'p1' });
    socket.receive('turnChanged', { playerId: 'p4' });
    socket.receive('finalMatchGraceStarted', { durationMs: 2750 });
  });
  const advice = within(screen.getByRole('complementary', { name: 'Game advice' }));
  expect(advice.getByText(/2.75 seconds/)).toBeVisible();
  expect(advice.getByRole('timer')).toHaveStyle({ animationDuration: '2750ms' });
  fireEvent.click(seat(2).getByRole('button', { name: 'Match slot 1' }));
  act(() => vi.advanceTimersByTime(2750));
  expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.queryByText('Final matching complete')).toBeNull();
  act(() => { receiveMatch(socket, 'won', 'p1', ref(), true); socket.accept(); });
  expect(screen.getByText('Give a card')).toBeVisible();
  fireEvent.click(seat(1).getByRole('button', { name: 'Give slot 1' }));
  expect(requests(socket).map(item => item.event)).toEqual(['attemptMatch', 'chooseCardToGive']);
  act(() => socket.receive('cardGiven', { from: ref('p1'), to: ref() }));
  expect(screen.queryByText('Final matching complete')).toBeNull();
  act(() => { socket.receive('penaltyCardDrawn', { target: ref('p2', 5) }); socket.accept(); });
  expect(screen.getByText('Final matching complete')).toBeVisible();
  expect(screen.queryAllByRole('button').every(button => button.disabled)).toBe(true);
});

it('matches occupied hand cards, locks immediately, reveals only on confirmation, and restores rejected controls', async () => {
  const { socket } = await board();
  expect(screen.getAllByRole('button', { name: /Match slot/ })).toHaveLength(16);
  expect(seat(1).queryByRole('button', { name: 'Match slot 5' })).not.toBeInTheDocument();
  const first = seat(2).getByRole('button', { name: 'Match slot 1' });
  fireEvent.click(first);
  fireEvent.click(seat(3).getByRole('button', { name: 'Match slot 2' }));
  expect(requests(socket)).toEqual([{ event: 'attemptMatch', payload: { target: ref() }, ack: expect.any(Function) }]);
  expect(first).toBeDisabled();
  expect(first.closest('[data-slot]')).toHaveClass('setup-hand__slot--selected');
  expect(seat(2).queryByRole('img', { name: /face up/ })).not.toBeInTheDocument();
  act(() => socket.reject({ code: 'INVALID_MATCH_TARGET', message: 'Choose another card.' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Choose another card.');
  expect(first).toBeEnabled();
  expect(first.closest('[data-slot]')).not.toHaveClass('setup-hand__slot--selected');
});

it.each(['deck', 'discard'])('%s draw allows replacement retries without matching any hand', async source => {
  const { socket } = await board('p1', source);
  expect(screen.queryByRole('button', { name: /^Match/ })).not.toBeInTheDocument();
  fireEvent.click(seat(2).getByRole('img', { name: 'Slot 1, face down' }));
  expect(requests(socket)).toHaveLength(0);
  fireEvent.click(seat(1).getByRole('button', { name: 'Replace slot 1 with drawn card' }));
  expect(requests(socket)[0]).toMatchObject({ event: 'swapDrawnCard', payload: { target: ref('p1') } });
  act(() => socket.reject({ code: 'INVALID_TARGET', message: 'Retry replacement' }));
  const retry = seat(1).getByRole('button', { name: 'Replace slot 2 with drawn card' });
  retry.focus();
  await userEvent.setup().keyboard('{Enter}');
  expect(requests(socket)[1]).toMatchObject({ event: 'swapDrawnCard', payload: { target: ref('p1', 2) } });
});

it('activated power selection takes priority over matching and replacement', async () => {
  const { socket } = await board('p1', 'deck', true);
  expect(screen.queryByRole('button', { name: /^Match/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Use', exact: true }));
  act(() => {
    socket.receive('powerActivated', { playerId: 'p1', power: 'selfPeek', cardId: 7 });
    socket.accept();
  });
  expect(screen.queryByRole('button', { name: 'Match', exact: true })).not.toBeInTheDocument();
  expect(seat(2).queryByRole('button')).not.toBeInTheDocument();
  fireEvent.click(seat(1).getByRole('button', { name: 'Peek at slot 2' }));
  expect(requests(socket).map(item => item.event)).toEqual(['usePower', 'choosePowerTargets']);
});

it('mandatory gifts focus owned choices, guard submission, and recover without a Skip', async () => {
  const { socket } = await board();
  act(() => receiveMatch(socket, 'won', 'p1', ref(), true));
  expect(screen.getByLabelText('Game advice')).toHaveTextContent('Choose one of your cards to give to Player 2');
  expect(screen.getAllByText(/give .*Player 2/i)).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /Don't use|Skip|^Use$|^Match$/ })).not.toBeInTheDocument();
  const first = seat(1).getByRole('button', { name: 'Give slot 1' });
  expect(first).toHaveFocus();
  expect(first.closest('[data-slot]')).toHaveClass('setup-hand__slot--giftable');
  fireEvent.click(first); fireEvent.click(seat(1).getByRole('button', { name: 'Give slot 2' }));
  expect(requests(socket).map(item => item.event)).toEqual(['chooseCardToGive']);
  expect(first.closest('[data-slot]')).toHaveClass('setup-hand__slot--selected');
  act(() => socket.reject({ code: 'INVALID_GIFT_TARGET', message: 'Choose a different gift.' }));
  expect(screen.getByLabelText('Game advice')).toHaveTextContent('Give a card');
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a different gift.');
  expect(first).toBeEnabled(); expect(first).toHaveFocus();
  expect(first.closest('[data-slot]')).not.toHaveClass('setup-hand__slot--selected');
  fireEvent.click(seat(1).getByRole('button', { name: 'Give slot 2' }));
  act(() => {
    socket.receive('cardGiven', { from: ref('p1', 2), to: ref(), card: { ...ref(), faceUp: false } });
    socket.receive('penaltyCardDrawn', { target: ref('p2', 5), card: { ...ref('p2', 5), faceUp: false } });
  });
  expect(screen.queryByText('Give a card')).not.toBeInTheDocument();
  expect(seat(1).queryByRole('img', { name: /Slot 2/ })).not.toBeInTheDocument();
  expect(seat(2).getByRole('img', { name: 'Slot 1, face down' })).toHaveAttribute('src', CARD_BACK_IMAGE);
});

it('another player sees public flips/results without gift controls and retains an unused attempt during settlement', async () => {
  const { socket } = await board('p4');
  act(() => receiveMatch(socket, 'won', 'p1', ref(), true));
  expect(await seat(2).findByRole('img', { name: 'Matched slot 1, face up' })).toHaveAttribute('src', CARD_IMAGES[5]);
  expect(screen.queryByLabelText('Game advice')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Give slot/ })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Draw from deck' })).toBeDisabled();
  fireEvent.click(seat(4).getByRole('button', { name: 'Match slot 2' }));
  expect(requests(socket)[0]).toMatchObject({ event: 'attemptMatch', payload: { target: ref('p4', 2) } });
});

it('expires wrong flips without restoring allowance and keeps result text readable after the player marker clears', async () => {
  const { socket } = await board();
  vi.useFakeTimers();
  fireEvent.click(seat(2).getByRole('button', { name: 'Match slot 1' }));
  act(() => {
    receiveMatch(socket);
    socket.receive('penaltyCardDrawn', { target: ref('p1', 5), card: { ...ref('p1', 5), faceUp: false } });
  });
  expect(seat(2).getByRole('img', { name: 'Slot 1, face up' })).toHaveAttribute('src', CARD_IMAGES[5]);
  expect(screen.getByRole('listitem', { name: 'Seat 1' })).toHaveClass('setup-player--flipped');
  expect(within(screen.getByLabelText('Game advice')).getByRole('status')).toHaveTextContent('Incorrect match');
  act(() => vi.advanceTimersByTime(1000));
  expect(seat(2).getByRole('img', { name: 'Slot 1, face down' })).toHaveAttribute('src', CARD_BACK_IMAGE);
  expect(screen.getByRole('listitem', { name: 'Seat 1' })).not.toHaveClass('setup-player--flipped');
  expect(screen.getByLabelText('Game advice')).toHaveTextContent('Incorrect match');
  expect(seat(2).getByRole('button', { name: 'Match slot 1' })).toBeDisabled();
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.queryByLabelText('Game advice')).not.toBeInTheDocument();
});

it('an accepted removal and later facedown slot reuse are not delayed or reversed by old flip animations', async () => {
  const { socket } = await board();
  vi.useFakeTimers();
  act(() => {
    socket.receive('discardPileUpdated', { top: { cardId: 18 } });
    socket.receive('turnChanged', { playerId: 'p1' });
    receiveMatch(socket, 'won', 'p1', ref(), true);
  });
  expect(screen.getByRole('img', { name: 'Discard pile' })).toHaveAttribute('src', CARD_IMAGES[5]);
  expect(seat(2).queryByRole('button', { name: 'Match slot 1' })).not.toBeInTheDocument();
  act(() => {
    socket.receive('cardGiven', { from: ref('p1'), to: ref(), card: { ...ref(), faceUp: false } });
    socket.receive('penaltyCardDrawn', { target: ref('p2', 5), card: { ...ref('p2', 5), faceUp: false } });
  });
  const replacement = seat(2).getByRole('img', { name: 'Slot 1, face down' });
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByRole('img', { name: 'Discard pile' })).toHaveAttribute('src', CARD_IMAGES[5]);
  expect(replacement).toBe(seat(2).getByRole('img', { name: 'Slot 1, face down' }));
  expect(replacement).toHaveAttribute('src', CARD_BACK_IMAGE);
});

it('supports keyboard matching and mandatory gifts, with readable private hand-limit warnings', async () => {
  const { socket } = await board();
  const user = userEvent.setup();
  const target = seat(2).getByRole('button', { name: 'Match slot 1' });
  target.focus(); await user.keyboard(' ');
  expect(requests(socket)[0].event).toBe('attemptMatch');
  act(() => receiveMatch(socket, 'won', 'p1', ref(), true));
  act(() => socket.accept());
  expect(seat(1).getByRole('button', { name: 'Give slot 1' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(requests(socket)[1].event).toBe('chooseCardToGive');
  act(() => socket.receive('handLimitWarning', { cardCount: 8, maxCards: 8 }));
  expect(screen.getByRole('alert')).toHaveTextContent('8 cards');
  expect(screen.getByRole('alert')).toHaveTextContent('end the game');
});

it.each(['abort', 'deal', 'loss'])('clears matching instructions, faces, and feedback on %s and ignores later timer completions', async boundary => {
  const { socket } = await board();
  vi.useFakeTimers();
  act(() => receiveMatch(socket, 'won', 'p1', ref(), true));
  expect(screen.getByText('Give a card')).toBeInTheDocument();
  act(() => socket.receive('handLimitWarning', { cardCount: 8, maxCards: 8 }));
  act(() => {
    if (boundary === 'abort') socket.receive('gameAborted', { reason: 'SERVER_ERROR', lobby: { players } });
    else if (boundary === 'deal') socket.receive('dealComplete', { dealId: 2, cards });
    else socket.disconnect();
  });
  expect(screen.queryByLabelText('Game advice')).not.toBeInTheDocument();
  act(() => vi.advanceTimersByTime(7000));
  expect(screen.queryByLabelText('Game advice')).not.toBeInTheDocument();
  if (boundary === 'deal') expect(screen.getAllByRole('img', { name: /Slot .*face down/ })).toHaveLength(16);
  else expect(screen.queryByRole('img')).not.toBeInTheDocument();
});

it('blocks a currently flipping target without blocking an unused viewer from matching another slot', async () => {
  const { socket } = await board('p4');
  vi.useFakeTimers();
  act(() => receiveMatch(socket, 'wrong', 'p1'));
  expect(seat(2).getByRole('button', { name: 'Match slot 1' })).toBeDisabled();
  expect(seat(2).getByRole('button', { name: 'Match slot 2' })).toBeEnabled();
  act(() => vi.advanceTimersByTime(1000));
  expect(seat(2).getByRole('button', { name: 'Match slot 1' })).toBeEnabled();
});
