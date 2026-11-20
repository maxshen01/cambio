// Known physical cards on four real sockets, plus an unseated privacy observer.
import assert from 'node:assert/strict';
import { activeHarness } from './room.js';
import { recordEvents } from './socket.js';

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

export async function matchRoom(t) {
  const room = await activeHarness(t, { random: () => 0 });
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

export function matchTarget(room, playerIndex, handSlotId = 1) {
  return { target: { playerId: room.clients[playerIndex].id, handSlotId } };
}

export async function sendMatchAction(room, index, event, payload) {
  const sender = [...room.clients, room.observer][index];
  sender.emit(event, payload);
  await room.drain(sender);
}

export function expectPublic(room, events) {
  room.records.forEach((record, index) => assert.deepEqual(record, index === 4 ? [] : events));
}

export async function expectMatchError(room, index, event, payload, code) {
  room.clear();
  const before = structuredClone(room.gameState);
  await sendMatchAction(room, index, event, payload);
  room.records.forEach((record, recipient) => {
    assert.deepEqual(record.map(item => item.event), recipient === index ? ['error'] : []);
    if (recipient === index) assert.equal(record[0].payload.code, code);
  });
  assert.deepEqual(room.gameState, before);
}
