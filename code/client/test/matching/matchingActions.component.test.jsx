// Fake sockets exercise immediate guards, correlation, and matching subscription/timer lifetimes.
import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useGameClient } from '../../src/game/useGameClient.js';
import { FakeSocket } from '../helpers/fakeSocket.js';
import { cards, players } from '../helpers/powerClient.js';

afterEach(() => vi.useRealTimers());
const ref = (playerId = 'p2', handSlotId = 1) => ({ playerId, handSlotId });
const matchingEvents = ['flipCard', 'matchResult', 'cardGiven', 'penaltyCardDrawn', 'handLimitWarning'];
const commands = socket => socket.emissions.filter(item => item.event !== 'joinRoom');

function activate(socket, localId = 'p1') {
  socket.receive('playerJoined', { players });
  socket.emissions.find(item => item.event === 'joinRoom').ack({ ok: true, playerId: localId, seatId: Number(localId.slice(1)) });
  socket.receive('dealComplete', { dealId: 1, cards });
  socket.receive('turnChanged', { playerId: 'p1' });
  socket.receive('discardPileUpdated', { top: { cardId: 4 } });
  socket.receive('turnChanged', { playerId: 'p1' });
}
function hook(localId = 'p1') {
  const socket = new FakeSocket();
  const rendered = renderHook(() => useGameClient(socket), { wrapper: StrictMode });
  act(() => rendered.result.current.actions.joinLobby('Player'));
  act(() => activate(socket, localId));
  return { socket, ...rendered };
}
function match(socket, outcome = 'wrong', whoFlipped = 'p1', target = ref(), giftRequired = false) {
  socket.receive('flipCard', { ...target, faceUp: true, cardId: 5 });
  socket.receive('matchResult', { target, whoFlipped, outcome, giftRequired,
    ...(outcome === 'won' ? { discardTop: { cardId: 5 } } : {}) });
}
function penalty(socket, target = ref('p1', 5)) {
  socket.receive('penaltyCardDrawn', { target, card: { ...target, faceUp: false, cardId: 88 } });
}

function enterGrace(socket) {
  socket.receive('cambioCalled', { playerId: 'p1' });
  for (const playerId of ['p2', 'p3', 'p4']) socket.receive('turnChanged', { playerId });
  socket.receive('finalMatchGraceStarted', { durationMs: 2750 });
}

it('uses the supplied duration once and rejects stale clicks and turn notices', () => {
  vi.useFakeTimers();
  const { socket, result } = hook();
  act(() => enterGrace(socket));
  const { actions } = result.current;
  act(() => {
    vi.advanceTimersByTime(2749);
    socket.receive('finalMatchGraceStarted', { durationMs: 5000 });
    socket.receive('turnChanged', { playerId: 'p3' });
  });
  expect(result.current.permissions).toMatchObject({ canMatch: true, canDraw: false, canReady: false, canCallCambio: false });
  expect(result.current.view.turnPlayerId).toBeNull();
  act(() => { vi.advanceTimersByTime(1); actions.attemptMatch(ref()); });
  expect(commands(socket)).toEqual([]);
  expect(result.current.permissions.canMatch).toBe(false);
});

it('keeps a delayed public flip and its automatic penalty unsettled across expiry', () => {
  vi.useFakeTimers();
  const { socket, result } = hook();
  act(() => {
    enterGrace(socket);
    socket.receive('flipCard', { ...ref(), faceUp: true, cardId: 6 });
    vi.advanceTimersByTime(2750);
  });
  expect(result.current.view.finalMatchSettling).toBe(true);
  act(() => socket.receive('matchResult', { whoFlipped: 'p3', target: ref(), outcome: 'wrong', giftRequired: false }));
  expect(result.current.view.finalMatchSettling).toBe(true);
  act(() => penalty(socket, ref('p3', 5)));
  expect(result.current.view.finalMatchSettling).toBe(false);
  expect(result.current.state.cards).toContainEqual({ ...ref('p3', 5), faceUp: false });
});

it.each(['spent', 'empty'])('grace preserves matching restrictions (%s)', reason => {
  const { socket, result } = hook();
  act(() => {
    if (reason === 'spent') match(socket, 'ineligible');
    else socket.receive('discardPileUpdated', { top: null });
    enterGrace(socket);
    result.current.actions.attemptMatch(ref());
  });
  expect(result.current.permissions.canMatch).toBe(false);
  expect(result.current.state.matchAttempted).toBe(reason === 'spent');
  expect(commands(socket)).toEqual([]);
});

it.each(['abort', 'deal', 'disconnect', 'unmount'])('cancels final matching on %s', reason => {
  vi.useFakeTimers();
  const { socket, result, unmount } = hook();
  act(() => enterGrace(socket));
  expect(vi.getTimerCount()).toBe(1);
  act(() => {
    if (reason === 'abort') socket.receive('gameAborted', { lobby: { players } });
    if (reason === 'deal') socket.receive('dealComplete', { dealId: 2, cards });
    if (reason === 'disconnect') socket.disconnect();
    if (reason === 'unmount') unmount();
    socket.receive('finalMatchGraceStarted', { durationMs: 2750 });
  });
  expect(vi.getTimerCount()).toBe(0);
  if (reason !== 'unmount') expect(result.current.state.finalMatchGrace).toBeNull();
});

it('validates occupancy, strips extra fields, and blocks overlapping gameplay before render', () => {
  const { socket, result } = hook();
  const actions = result.current.actions;
  act(() => {
    actions.attemptMatch(ref('missing'));
    actions.attemptMatch(ref('p1', 8));
    actions.chooseCardToGive(ref('p1'));
  });
  expect(commands(socket)).toEqual([]);
  act(() => {
    actions.attemptMatch({ ...ref(), cardId: 99 });
    actions.attemptMatch(ref('p3'));
    actions.drawFromDeck(); actions.drawFromDiscard(); actions.replaceHandCard(1); actions.usePower();
  });
  expect(commands(socket)).toEqual([{ event: 'attemptMatch', payload: { target: ref() }, ack: expect.any(Function) }]);
  expect(result.current.permissions).toMatchObject({ canMatch: false, canDraw: false });
  expect(result.current.state.matchFlips).toEqual([]);
});

it.each(['deck', 'discard'])('blocks both match targets while holding a %s draw', source => {
  const { socket, result } = hook();
  const actions = result.current.actions;
  act(() => socket.receive('cardDrawn', { playerId: 'p1', source, faceUp: true, cardId: 7, availablePower: source === 'deck' ? 'selfPeek' : null }));
  act(() => {
    actions.attemptMatch(ref('p1'));
    actions.attemptMatch(ref('p2'));
  });
  expect(commands(socket)).toEqual([]);
  expect(result.current.permissions).toMatchObject({ canMatch: false, canReplace: true });
  expect(result.current.state.matchAttempted).toBe(false);
});

it("rejection restores matching and preserves another player's pending draw", () => {
  for (const source of ['deck', 'discard']) {
    const { socket, result, unmount } = hook('p4');
    act(() => {
      socket.receive('cardDrawn', source === 'deck' ? { playerId: 'p1', source, faceUp: false, availablePower: null }
        : { playerId: 'p1', source, faceUp: true, cardId: 7, availablePower: null });
      if (source === 'discard') socket.receive('discardPileUpdated', { top: { cardId: 4 } });
    });
    const held = result.current.state.drawnCard;
    act(() => result.current.actions.attemptMatch(ref()));
    act(() => socket.reject({ code: 'INVALID_MATCH_TARGET', message: 'Retry' }));
    expect(result.current.state.drawnCard).toBe(held);
    expect(result.current.state.matchAttempted).toBe(false);
    expect(result.current.permissions).toMatchObject({ canMatch: true, canReplace: false });
    act(() => result.current.actions.attemptMatch(ref('p3')));
    expect(commands(socket).filter(item => item.event === 'attemptMatch')).toHaveLength(2);
    unmount();
  }
});

it.each(['won', 'sameRankNoEffect', 'ineligible'])('accepted %s stays consumed after animation; identical-face new discard restores matching off turn', outcome => {
  vi.useFakeTimers();
  const { socket, result } = hook();
  const actions = result.current.actions;
  act(() => actions.attemptMatch(ref()));
  act(() => match(socket, outcome));
  act(() => socket.accept());
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current.state.matchFlips).toEqual([]);
  expect(result.current.permissions.canMatch).toBe(false);
  act(() => { actions.attemptMatch(ref('p3')); socket.receive('turnChanged', { playerId: 'p2' }); actions.attemptMatch(ref('p3')); });
  expect(commands(socket)).toHaveLength(1);
  act(() => {
    socket.receive('discardPileUpdated', { top: { cardId: 4 } });
    socket.receive('turnChanged', { playerId: 'p2' });
    actions.attemptMatch(ref('p3'));
  });
  expect(commands(socket)).toHaveLength(2);
});

it('another player result, draw, turn, penalty, warning, or unrelated error cannot unlock a pending match', () => {
  const { socket, result } = hook();
  const actions = result.current.actions;
  act(() => actions.attemptMatch(ref()));
  act(() => {
    match(socket, 'wrong', 'p3', ref('p4'));
    penalty(socket, ref('p3', 5));
    socket.receive('turnChanged', { playerId: 'p2' });
    socket.receive('cardDrawn', { playerId: 'p2', source: 'deck', faceUp: false, availablePower: null });
    socket.receive('handLimitWarning', { cardCount: 8, maxCards: 8 });
    socket.emissions[0].ack({ ok: false, error: { code: 'INVALID_POWER_TARGET', message: 'Unrelated' } });
    actions.attemptMatch(ref('p3'));
  });
  expect(result.current.state.pendingRequest.action).toBe('attemptMatch');
  expect(commands(socket)).toHaveLength(1);
  act(() => match(socket));
  expect(result.current.state.pendingRequest.action).toBe('attemptMatch');
  act(() => { penalty(socket, ref('p4', 5)); actions.attemptMatch(ref('p3')); });
  expect(commands(socket)).toHaveLength(1);
  act(() => penalty(socket));
  expect(result.current.state.pendingRequest.action).toBe('attemptMatch');
  act(() => socket.accept());
  expect(result.current.state.pendingRequest).toBeNull();
});

it('matching broadcasts cannot unlock a pending deck draw or replacement', () => {
  const { socket, result } = hook();
  const actions = result.current.actions;
  act(() => {
    actions.drawFromDeck();
    match(socket, 'ineligible', 'p3', ref('p4'));
    penalty(socket, ref('p3', 5));
    actions.attemptMatch(ref()); actions.drawFromDeck();
  });
  expect(commands(socket).map(item => item.event)).toEqual(['drawCard']);
  act(() => socket.receive('cardDrawn', { playerId: 'p1', source: 'deck', faceUp: true, cardId: 6, availablePower: null }));
  act(() => socket.accept());
  act(() => {
    actions.replaceHandCard(1);
    match(socket, 'sameRankNoEffect', 'p4', ref('p3'));
    actions.attemptMatch(ref()); actions.replaceHandCard(2);
  });
  expect(commands(socket).map(item => item.event)).toEqual(['drawCard', 'swapDrawnCard']);
  act(() => {
    socket.receive('cardSwapped', { kind: 'drawn', target: ref('p1') });
    socket.receive('discardPileUpdated', { top: { cardId: 5 } });
  });
  expect(result.current.state.pendingRequest.action).toBe('swapDrawnCard');
  act(() => socket.receive('turnChanged', { playerId: 'p2' }));
  act(() => socket.accept());
  expect(result.current.state.pendingRequest).toBeNull();
  expect(result.current.permissions.canMatch).toBe(true);
  act(() => actions.attemptMatch(ref()));
  expect(commands(socket).at(-1).event).toBe('attemptMatch');
});

it('public gifts prompt only the matcher and keep unused players eligible while turn controls pause', () => {
  const { socket, result } = hook();
  act(() => match(socket, 'won', 'p3', ref(), true));
  expect(result.current.view.giftPrompt).toBeNull();
  expect(result.current.permissions).toMatchObject({ canMatch: true, canGive: false, canDraw: false });
  act(() => { result.current.actions.drawFromDeck(); result.current.actions.chooseCardToGive(ref('p1')); });
  expect(commands(socket)).toEqual([]);
  act(() => result.current.actions.attemptMatch(ref('p4')));
  expect(commands(socket)[0].event).toBe('attemptMatch');
});

it('mandatory gifts guard own targets and hold the shared lock through the recipient penalty', () => {
  const { socket, result } = hook();
  const actions = result.current.actions;
  act(() => { actions.attemptMatch(ref()); match(socket, 'won', 'p1', ref(), true); });
  expect(result.current.view.giftPrompt).toEqual({ recipientPlayerId: 'p2' });
  act(() => socket.accept());
  act(() => { actions.chooseCardToGive(ref('p3')); actions.chooseCardToGive(ref('p1', 8)); });
  expect(commands(socket)).toHaveLength(1);
  act(() => { actions.chooseCardToGive(ref('p1')); actions.chooseCardToGive(ref('p1', 2)); actions.attemptMatch(ref('p3')); });
  expect(commands(socket).map(item => item.event)).toEqual(['attemptMatch', 'chooseCardToGive']);
  act(() => socket.reject({ code: 'INVALID_GIFT_TARGET', message: 'Retry gift' }));
  expect(result.current.permissions.canGive).toBe(true);
  act(() => actions.chooseCardToGive(ref('p1', 2)));
  act(() => socket.receive('cardGiven', { from: ref('p1', 2), to: ref(), card: { ...ref(), faceUp: false, cardId: 88 } }));
  expect(result.current.state.pendingRequest).toEqual({ action: 'chooseCardToGive', target: ref('p1', 2) });
  act(() => { penalty(socket, ref('p4', 5)); actions.drawFromDeck(); actions.chooseCardToGive(ref('p1')); });
  expect(commands(socket)).toHaveLength(3);
  act(() => penalty(socket, ref('p2', 5)));
  act(() => socket.accept());
  expect(result.current.state.pendingMatch).toBeNull();
  expect(result.current.permissions).toMatchObject({ canDraw: true, canMatch: false, canGive: false });
  expect(result.current.state.cards.every(card => !card.faceUp && !('cardId' in card))).toBe(true);
});

it('a wrong result after reveal expiry waits for its penalty and starts fresh feedback', () => {
  vi.useFakeTimers();
  const { socket, result } = hook();
  act(() => {
    result.current.actions.attemptMatch(ref());
    socket.receive('flipCard', { ...ref(), faceUp: true, cardId: 5 });
    vi.advanceTimersByTime(1100);
  });
  expect(result.current.state.matchFlips).toEqual([]);
  act(() => socket.receive('matchResult', { target: ref(), whoFlipped: 'p1', outcome: 'wrong', giftRequired: false }));
  expect(result.current.state.pendingRequest.action).toBe('attemptMatch');
  act(() => penalty(socket, ref('p1', 5)));
  act(() => socket.accept());
  expect(result.current.state.pendingRequest).toBeNull();
  expect(result.current.state.matchAttempted).toBe(true);
  const first = result.current.state.matchFeedback;
  act(() => {
    vi.advanceTimersByTime(500);
    socket.receive('matchResult', { target: ref(), whoFlipped: 'p3', outcome: 'wrong', giftRequired: false });
    vi.advanceTimersByTime(500);
  });
  expect(result.current.state.matchFeedback.id).toBeGreaterThan(first.id);
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.state.matchFeedback).toBeNull();
  expect(result.current.state.discardTop).toEqual({ cardId: 4 });
});

it('expires overlapping flips independently and prevents stale expirations from hiding replacement faces', () => {
  vi.useFakeTimers();
  const { socket, result } = hook();
  act(() => socket.receive('flipCard', { ...ref(), faceUp: true, cardId: 5 }));
  act(() => vi.advanceTimersByTime(500));
  act(() => socket.receive('flipCard', { ...ref(), faceUp: true, cardId: 6 }));
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.state.matchFlips[0].card.cardId).toBe(6);
  act(() => penalty(socket, ref()));
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.state.matchFlips).toEqual([]);
  expect(result.current.state.cards.find(card => card.playerId === 'p2' && card.handSlotId === 1)).toEqual({ ...ref(), faceUp: false });
});

it.each(['abort', 'deal', 'loss'])('cleans requests, reveals, timers, and late callbacks after %s', boundary => {
  vi.useFakeTimers();
  const { socket, result, unmount } = hook();
  const old = result.current.actions;
  const saved = [...socket.listeners.get('flipCard')][0];
  act(() => {
    old.attemptMatch(ref()); match(socket, 'won', 'p1', ref(), true);
    socket.accept(); old.chooseCardToGive(ref('p1'));
  });
  expect(vi.getTimerCount()).toBe(3);
  act(() => {
    if (boundary === 'abort') socket.receive('gameAborted', { reason: 'SERVER_ERROR', lobby: { players } });
    else if (boundary === 'deal') socket.receive('dealComplete', { dealId: 2, cards });
    else socket.disconnect();
    old.chooseCardToGive(ref('p1')); old.attemptMatch(ref('p3'));
    socket.accept();
  });
  expect(vi.getTimerCount()).toBe(0);
  const before = result.current.state;
  act(() => { saved({ ...ref(), faceUp: true, cardId: 5 }); vi.advanceTimersByTime(2000); });
  expect(result.current.state).toBe(before);
  expect(result.current.state).toMatchObject({ matchFlips: [], pendingMatch: null, pendingRequest: null, matchFeedback: null });
  expect(commands(socket)).toHaveLength(2);
  unmount();
});

it('cleans StrictMode listeners/timers and ignores detached sockets and stale actions after replacement/unmount', () => {
  vi.useFakeTimers();
  const socket = new FakeSocket();
  const rendered = renderHook(({ connection }) => useGameClient(connection), { initialProps: { connection: socket }, wrapper: StrictMode });
  act(() => rendered.result.current.actions.joinLobby('Player'));
  act(() => activate(socket));
  const actions = rendered.result.current.actions;
  const saved = matchingEvents.map(event => [...socket.listeners.get(event)][0]);
  for (const event of matchingEvents) expect(socket.listeners.get(event).size).toBe(1);
  act(() => { actions.attemptMatch(ref()); match(socket); });
  const replacement = new FakeSocket();
  rendered.rerender({ connection: replacement });
  expect(vi.getTimerCount()).toBe(0);
  const before = rendered.result.current.state;
  act(() => {
    saved[0]({ ...ref(), faceUp: true, cardId: 5 });
    saved[1]({ target: ref(), whoFlipped: 'p1', outcome: 'won', giftRequired: true });
    actions.attemptMatch(ref('p3')); actions.chooseCardToGive(ref('p1'));
  });
  expect(rendered.result.current.state).toBe(before);
  for (const listeners of socket.listeners.values()) expect(listeners.size).toBe(0);
  rendered.unmount();
  for (const listeners of replacement.listeners.values()) expect(listeners.size).toBe(0);
  act(() => { saved[0]({ ...ref(), faceUp: true, cardId: 5 }); actions.attemptMatch(ref('p3')); });
  expect(commands(socket)).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});

it('unrelated matching results/errors cannot release a power activation or erase its pending action', () => {
  const { socket, result } = hook();
  const actions = result.current.actions;
  act(() => {
    socket.receive('cardDrawn', { playerId: 'p1', source: 'deck', faceUp: true, cardId: 7, availablePower: 'selfPeek' });
    actions.usePower();
    match(socket, 'ineligible', 'p3', ref('p4'));
    socket.emissions[0].ack({ ok: false, error: { code: 'MATCH_NOT_AVAILABLE', message: 'Unrelated match' } });
    actions.usePower(); actions.attemptMatch(ref());
  });
  expect(commands(socket).map(item => item.event)).toEqual(['usePower']);
  expect(result.current.state).toMatchObject({ pendingRequest: { action: 'usePower' } });
  act(() => socket.receive('powerActivated', { playerId: 'p1', power: 'selfPeek', cardId: 7 }));
  act(() => socket.accept());
  expect(result.current.state.pendingRequest).toBeNull();
  expect(result.current.permissions.canChoosePowerTargets).toBe(true);
});
