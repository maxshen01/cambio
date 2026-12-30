// Checks ownership and private-face lifetimes independently of React and socket listeners.
import { expect, it } from 'vitest';
import { initialGameClientState } from '../../src/game/gameClientState.js';
import { gameClientReducer } from '../../src/game/gameClientReducer.js';
import { gameplayRequested } from '../helpers/gameplayRequest.js';
import { activeClientState, powerDraw } from '../helpers/powerClient.js';
import { selectGameClient } from '../../src/game/gameSelectors.js';

function joinedState() {
  return {
    ...initialGameClientState(true),
    identity: { playerId: 'p1', seatId: 1 },
    players: [1, 2, 3, 4].map(seatId => ({
      playerId: `p${seatId}`, seatId, displayName: `Player ${seatId}`, connected: true, isReady: true,
    })),
  };
}

function openingView() {
  return [1, 2, 3, 4].flatMap(player => [1, 2, 3, 4].map(handSlotId => ({
    playerId: `p${player}`, handSlotId,
    ...(player === 1 && [2, 4].includes(handSlotId)
      ? { faceUp: true, cardId: handSlotId === 2 ? 53 : 54 } : { faceUp: false }),
  })));
}

it('owns its opening view independently of later payload or state mutations', () => {
  const before = joinedState();
  const cards = openingView();
  const expected = structuredClone(cards);
  const next = gameClientReducer(before, { type: 'dealReceived', dealId: 1, cards });
  expect(next.cards).toEqual(expected);
  cards[1].cardId = 7;
  cards.pop();
  expect(next.cards).toEqual(expected);
  next.cards[3].faceUp = false;
  expect(cards[3].faceUp).toBe(true);
  expect(before.cards).toEqual([]);
  expect(before.players.every(player => player.isReady)).toBe(true);
  expect(next.players.every(player => !player.isReady)).toBe(true);
});

it('rejects opening deals before membership or a full room is confirmed', () => {
  const joined = joinedState();
  const action = { type: 'dealReceived', dealId: 1, cards: openingView() };
  for (const state of [
    initialGameClientState(true),
    { ...joined, identity: null },
    { ...joined, players: joined.players.slice(1) },
    { ...joined, identity: { playerId: 'outsider', seatId: 1 } },
    { ...joined, connection: 'failed' },
  ]) {
    expect(gameClientReducer(state, action)).toBe(state);
  }
});

it('retains memorization faces through other confirmations and rejection, then removes them on local confirmation', () => {
  const memorization = gameClientReducer(joinedState(), { type: 'dealReceived', dealId: 1, cards: openingView() });
  const requested = gameClientReducer(memorization, { type: 'readyRequested' });
  const otherReady = gameClientReducer(requested, { type: 'readinessReceived', playerId: 'p2', isReady: true });
  expect(otherReady.readyPending).toBe(true);
  expect(otherReady.cards).toEqual(memorization.cards);
  const rejected = gameClientReducer(otherReady, {
    type: 'commandRejected', error: { code: 'READY_NOT_AVAILABLE', message: 'Try again' },
  });
  expect(rejected.cards).toEqual(memorization.cards);
  expect(selectGameClient(rejected).permissions.canReady).toBe(true);
  const confirmed = gameClientReducer(rejected, { type: 'readinessReceived', playerId: 'p1', isReady: true });
  expect(confirmed.cards.every(card => !card.faceUp && !('cardId' in card))).toBe(true);
  expect(memorization.cards.filter(card => card.faceUp)).toHaveLength(2);
  expect(selectGameClient(confirmed).permissions.canReady).toBe(false);
});

it('activation removes opening faces even if a local readiness notice was not received', () => {
  const memorization = gameClientReducer(joinedState(), { type: 'dealReceived', dealId: 1, cards: openingView() });
  const active = gameClientReducer(memorization, { type: 'turnChanged', playerId: 'p1' });
  expect(active.stage).toBe('active');
  expect(active.cards).toHaveLength(16);
  expect(active.cards.every(card => !card.faceUp && !('cardId' in card))).toBe(true);
  expect(selectGameClient(active).permissions).toMatchObject({ canDraw: true, canReady: false });
});

function pendingDraw() {
  const requested = gameClientReducer(activeClientState(), gameplayRequested({ action: 'drawCard', source: 'deck' }));
  return gameClientReducer(requested, { type: 'drawnCardReceived', card: powerDraw() });
}

it.each([
  ['joining', () => gameClientReducer(initialGameClientState(true), { type: 'joinRequested' })],
  ['memorization', () => {
    const dealt = gameClientReducer(joinedState(), { type: 'dealReceived', dealId: 1, cards: openingView() });
    return gameClientReducer(dealt, { type: 'readyRequested' });
  }],
  ['private draw before acknowledgement', pendingDraw],
  ['waiting for the next turn', () => {
    const offered = gameClientReducer(pendingDraw(), { type: 'commandAcknowledged' });
    const skipping = gameClientReducer(offered, gameplayRequested({ action: 'skipPower' }));
    return gameClientReducer(skipping, { type: 'discardPileReceived', top: { cardId: 7 } });
  }],
])('loss during %s clears private state and ignores late events and requests', (_stage, fixture) => {
  const lost = gameClientReducer(fixture(), { type: 'connectionLost' });
  expect(lost).toMatchObject({
    connection: 'lost', identity: null, players: [], cards: [], stage: 'waitingForPlayers', turnPlayerId: null,
    drawnCard: null, discardTop: null, movement: null, powerPrompt: null,
    joinPending: false, readyPending: false, pendingRequest: null, awaitingTurn: false,
  });
  for (const action of [
    { type: 'connectionEstablished' },
    { type: 'joinRequested' },
    { type: 'joinAcknowledged', identity: { playerId: 'p1', seatId: 1 } },
    { type: 'playersReceived', players: joinedState().players },
    { type: 'dealReceived', dealId: 1, cards: openingView() },
    { type: 'turnChanged', playerId: 'p1' },
  ]) {
    expect(gameClientReducer(lost, action)).toBe(lost);
  }
  expect(Object.values(selectGameClient(lost).permissions).every(value => !value)).toBe(true);
});
