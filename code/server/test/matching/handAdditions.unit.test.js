// Domain foundations for mandatory additions; no matching transport is exposed yet.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lowestVacantSlot, addPenaltyCard, giveCardWithPenalty } from '../../src/game/handAdditions.js';
import { activeGame, allCards } from '../helpers/activeGame.js';

function handSize(state, player, count) {
  state.deck.cards.push(...player.hand.map(slot => slot.card));
  player.hand = Array.from({ length: count }, (_, index) => ({ handSlotId: index + 1, card: state.deck.cards.pop() }));
}

function unchanged(state, action, expected) {
  const before = structuredClone(state);
  assert.deepEqual(action(), expected);
  assert.deepEqual(state, before);
}

test('allocation uses the lowest vacancy regardless of hand order, and stops at eight', () => {
  const state = activeGame();
  const player = state.players[0];
  handSize(state, player, 8);
  assert.equal(lowestVacantSlot(player), null);
  player.hand = player.hand.filter(slot => ![2, 5].includes(slot.handSlotId)).reverse();
  assert.equal(lowestVacantSlot(player), 2);
  player.hand = [];
  assert.equal(lowestVacantSlot(player), 1);
});

test('penalties fill sparse hands directly without changing the pending draw, turn, or powers', () => {
  const state = activeGame();
  const player = state.players[0];
  const removed = player.hand.splice(1, 1)[0];
  state.deck.cards.unshift(removed.card);
  player.drawnCard = state.deck.cards.pop();
  player.drawnFrom = 'discard';
  state.turnStep = 'awaitingDrawnCardResolution';
  state.pendingMatch = { matcherPlayerId: 'p2', recipientPlayerId: 'p3', stage: 'awaitingGift' };
  const before = structuredClone(state);
  const originals = new Set(allCards(state));
  const index = state.deck.cards.findIndex(card => card.power === 'blindSwap');
  const [penalty] = state.deck.cards.splice(index, 1);
  state.deck.cards.push(penalty);
  const result = addPenaltyCard(state, player);
  assert.equal(result.kind, 'added');
  assert.deepEqual(result.penalty, { handSlotId: 2, card: penalty });
  assert.equal(result.handLimitWarning, false);
  assert.equal(player.hand.find(slot => slot.handSlotId === 2).card, penalty);
  assert.equal(player.drawnCard.cardId, before.players[0].drawnCard.cardId);
  assert.equal(player.drawnFrom, 'discard');
  for (const key of ['turn', 'turnStep', 'pendingPower', 'pendingMatch']) assert.deepEqual(state[key], before[key]);
  assert.deepEqual(new Set(allCards(state)), originals);
  assert.equal(allCards(state).length, 108);
});

test('the eighth card warns, dropping below eight permits another warning, and overflow is immutable', () => {
  const state = activeGame();
  const player = state.players[0];
  handSize(state, player, 7);
  player.drawnCard = state.deck.cards.pop();
  player.drawnFrom = 'deck';
  state.turnStep = 'awaitingDrawnCardResolution';
  assert.equal(addPenaltyCard(state, player).handLimitWarning, true);
  unchanged(state, () => addPenaltyCard(state, player), { kind: 'overflow', playerId: player.id });
  state.deck.cards.push(player.hand.splice(3, 1)[0].card);
  assert.equal(addPenaltyCard(state, player).handLimitWarning, true);
  assert.equal(player.hand.length, 8);
});

test('penalty draws retry ordinary refill and preserve the top two discards and remaining deck order', () => {
  for (const count of [0, 1, 2, 3]) {
    const state = activeGame();
    state.discardPile.cards = state.deck.cards.splice(-5);
    state.discardPile.topMatchStatus = 'matched';
    state.deck.cards = count ? state.deck.cards.slice(-count) : [];
    const originals = new Set(allCards(state));
    const deck = [...state.deck.cards];
    const discards = [...state.discardPile.cards];
    const result = addPenaltyCard(state, state.players[0], () => 0);
    assert.equal(result.kind, 'added');
    assert.equal(result.penalty.card, count ? deck.at(-1) : discards[0]);
    assert.deepEqual(state.discardPile.cards, discards.slice(-2));
    assert.equal(state.discardPile.topMatchStatus, 'matched');
    if (count > 1) assert.deepEqual(state.deck.cards.slice(-(count - 1)), deck.slice(0, -1));
    assert.deepEqual(new Set(allCards(state)), originals);
    assert.equal(allCards(state).length, originals.size);
  }
});

test('short discard piles defer refill until a later penalty can recycle older cards', () => {
  const state = activeGame();
  state.deck.cards = state.deck.cards.slice(-2);
  state.discardPile.cards = [];
  addPenaltyCard(state, state.players[0]);
  assert.equal(state.deck.cards.length, 1);
  state.discardPile.cards.push(...state.players[1].hand.splice(0, 3).map(slot => slot.card));
  const topTwo = state.discardPile.cards.slice(-2);
  addPenaltyCard(state, state.players[0]);
  assert.equal(state.deck.cards.length, 1);
  assert.deepEqual(state.discardPile.cards, topTwo);
});

test('unavailable penalties and overflow fail without mutations or randomness', () => {
  for (const count of [0, 1, 2]) {
    const state = activeGame();
    state.discardPile.cards = count ? state.deck.cards.splice(-count) : [];
    state.deck.cards = [];
    unchanged(state, () => addPenaltyCard(state, state.players[0], () => assert.fail('No shuffle on failure')),
      { kind: 'penaltyUnavailable' });
  }
  const state = activeGame();
  handSize(state, state.players[0], 8);
  state.discardPile.cards = state.deck.cards.splice(-5);
  state.deck.cards = [];
  unchanged(state, () => addPenaltyCard(state, state.players[0], () => assert.fail('No shuffle on overflow')),
    { kind: 'overflow', playerId: 'p1' });
});

test('gift and penalty use successive lowest vacancies, preserve cards, and warn at eight', () => {
  const state = activeGame();
  const [giver, recipient] = state.players;
  giver.drawnCard = state.deck.cards.pop();
  giver.drawnFrom = 'deck';
  state.turnStep = 'awaitingDrawnCardResolution';
  state.pendingMatch = { matcherPlayerId: giver.id, recipientPlayerId: recipient.id, stage: 'awaitingGift' };
  const held = giver.drawnCard;
  handSize(state, recipient, 8);
  state.deck.cards.unshift(...recipient.hand.filter(slot => [2, 5].includes(slot.handSlotId)).map(slot => slot.card));
  recipient.hand = recipient.hand.filter(slot => ![2, 5].includes(slot.handSlotId)).reverse();
  const originals = new Set(allCards(state));
  const gift = giver.hand[2].card;
  const penalty = state.deck.cards.at(-1);
  const result = giveCardWithPenalty(state, giver, recipient, 3);
  assert.equal(result.kind, 'given');
  assert.equal(result.fromHandSlotId, 3);
  assert.deepEqual(result.gift, { handSlotId: 2, card: gift });
  assert.deepEqual(result.penalty, { handSlotId: 5, card: penalty });
  assert.equal(result.handLimitWarning, true);
  assert.equal(giver.hand.length, 3);
  assert.equal(recipient.hand.length, 8);
  assert.equal(giver.hand.some(slot => slot.handSlotId === 3), false);
  assert.deepEqual(new Set(allCards(state)), originals);
  assert.equal(allCards(state).length, 108);
  assert.equal(state.turn, 'p1');
  assert.equal(state.turnStep, 'awaitingDrawnCardResolution');
  assert.equal(giver.drawnCard, held);
  assert.equal(giver.drawnFrom, 'deck');
  assert.deepEqual(state.pendingMatch, { matcherPlayerId: giver.id, recipientPlayerId: recipient.id, stage: 'awaitingGift' });
});

test('gift preflight prevents partial transfers on overflow, unavailable penalties, or invalid slots', () => {
  for (const failure of ['overflow', 'penaltyUnavailable', 'invalidGift']) {
    const state = activeGame();
    const [giver, recipient] = state.players;
    if (failure === 'overflow') handSize(state, recipient, 7);
    if (failure === 'penaltyUnavailable') state.deck.cards = [];
    const expected = failure === 'overflow' ? { kind: failure, playerId: recipient.id } : { kind: failure };
    unchanged(state, () => giveCardWithPenalty(state, giver, recipient, failure === 'invalidGift' ? 8 : 1), expected);
  }
});

test('gift preflight can supply a penalty from refill before transferring either card', () => {
  const state = activeGame();
  state.discardPile.cards = state.deck.cards.splice(-3);
  state.deck.cards = [];
  const [giver, recipient] = state.players;
  const penalty = state.discardPile.cards[0];
  const result = giveCardWithPenalty(state, giver, recipient, 1, () => 0);
  assert.equal(result.kind, 'given');
  assert.equal(result.gift.handSlotId, 5);
  assert.deepEqual(result.penalty, { handSlotId: 6, card: penalty });
  assert.equal(result.handLimitWarning, false);
  assert.equal(state.discardPile.cards.length, 2);
});
