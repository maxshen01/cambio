// Known physical cards on four real sockets, plus an unseated privacy observer.
import assert from 'node:assert/strict';
import { activeHarness } from './room.js';
import { accepted, rejectedCommand, recordEvents } from './socket.js';

export function putMatchCard(state, playerIndex, slotId, rank, suit = 'clubs') {
  const index = state.deck.cards.findIndex(card => card.rank === rank && card.suit === suit);
  assert.ok(index >= 0, 'Fixture card must exist');
  const slot = state.players[playerIndex].hand.find(slot => slot.handSlotId === slotId);
  [slot.card, state.deck.cards[index]] = [state.deck.cards[index], slot.card];
  return slot.card;
}

export function resizeMatchHand(state, playerIndex, count) {
  const player = state.players[playerIndex];
  state.deck.cards.unshift(...player.hand.map(slot => slot.card));
  player.hand = Array.from({ length: count }, (_, index) => ({ handSlotId: index + 1, card: state.deck.cards.pop() }));
}

export async function matchRoom(t, options = {}) {
  const room = await activeHarness(t, { random: () => 0, ...options });
  const state = room.gameState;
  const index = state.deck.cards.findIndex(card => card.rank === 5 && card.suit === 'hearts');
  state.discardPile.cards.push(...state.deck.cards.splice(index, 1));
  state.discardPile.topMatchStatus = 'eligible';
  for (const [player, rank, suit] of [[0, 5, 'clubs'], [1, 5, 'diamonds'], [2, 6, 'clubs'], [3, 5, 'spades']]) {
    putMatchCard(state, player, 1, rank, suit);
  }
  const observer = await room.connect();
  const recipients = [...room.clients, observer];
  const { records, clear } = recordEvents(t, recipients);
  return { ...room, observer, recipients, records, clear };
}

// Resolve the last turn through the socket, controlling only the completion timer.
export async function timedFinalRoom(t) {
  const timers = [];
  const room = await matchRoom(t, {
    schedule(callback, delay) {
      const timer = { callback, delay, cancelled: false };
      timers.push(timer);
      return () => { timer.cancelled = true; };
    },
  });
  let now = 5000;
  t.mock.method(Date, 'now', () => now);
  const state = room.gameState;
  state.finalMatchGraceMs = 2750;
  state.phase = 'finalRound';
  state.cambioCalledBy = state.players[1].id;
  state.players[1].calledCambio = true;
  await sendMatchAction(room, 0, 'drawCard', { source: 'discard' });
  await sendMatchAction(room, 0, 'swapDrawnCard', matchTarget(room, 0));
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 2750);
  for (const record of room.records.slice(0, 4)) {
    assert.deepEqual(record.map(item => item.event), [
      'cardDrawn', 'discardPileUpdated', 'cardSwapped', 'discardPileUpdated', 'finalMatchGraceStarted',
    ]);
  }
  assert.deepEqual(room.records[4], []);
  room.clear();
  return { ...room, timers, setElapsed(ms) { now = 5000 + ms; } };
}

// Hold the server clock still while real socket commands cross the deadline.
export async function graceRoom(t) {
  const room = await matchRoom(t);
  const state = room.gameState;
  let elapsed = 0;
  t.mock.method(Date, 'now', () => 5000 + elapsed);
  state.players[1].calledCambio = true;
  Object.assign(state, {
    phase: 'finalRound', cambioCalledBy: state.players[1].id,
    turn: null, turnStep: null, finalMatchGraceDeadline: 6000,
  });
  return { ...room, setElapsed(ms) { elapsed = ms; } };
}

export function matchTarget(room, playerIndex, handSlotId = 1) {
  return { target: { playerId: room.clients[playerIndex].id, handSlotId } };
}

export async function sendMatchAction(room, index, event, payload) {
  const sender = room.recipients[index];
  await accepted(sender, event, payload);
  await room.drain(sender);
}

export function expectPublic(room, events) {
  room.records.forEach((record, index) => assert.deepEqual(record, index === 4 ? [] : events));
}

export async function expectMatchError(room, index, event, payload, code) {
  room.clear();
  const before = structuredClone(room.gameState);
  const sender = room.recipients[index];
  await rejectedCommand(sender, event, payload, code);
  await room.drain(sender);
  room.records.forEach(record => assert.deepEqual(record, []));
  assert.deepEqual(room.gameState, before);
}
