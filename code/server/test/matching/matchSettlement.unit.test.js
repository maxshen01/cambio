// Mandatory settlement integrates decisions/additions while keeping turn state suspended.
import assert from 'node:assert/strict';
import test from 'node:test';
import { attemptMatch, chooseCardToGive, isFinalMatchingComplete } from '../../src/game/matchSettlement.js';
import { callCambio, drawCard, discardDrawnCard, swapDrawnCard } from '../../src/game/turns/actions.js';
import { usePower, skipPower, choosePowerTargets, choosePowerSwap, finishPowerPeek } from '../../src/game/turns/powers.js';
import { activeGame, allCards, rejectsUnchanged } from '../helpers/activeGame.js';

const target = (playerId, handSlotId = 1) => ({ target: { playerId, handSlotId } });

function putCard(state, playerId, handSlotId, rank, suit = 'clubs') {
  const index = state.deck.cards.findIndex(card => card.rank === rank && card.suit === suit);
  assert.ok(index >= 0);
  const slot = state.players.find(player => player.id === playerId).hand.find(slot => slot.handSlotId === handSlotId);
  [slot.card, state.deck.cards[index]] = [state.deck.cards[index], slot.card];
  return slot.card;
}

function fixture() {
  const state = activeGame();
  const index = state.deck.cards.findIndex(card => card.rank === 5 && card.suit === 'hearts');
  state.discardPile.cards.push(...state.deck.cards.splice(index, 1));
  state.discardPile.topMatchStatus = 'eligible';
  putCard(state, 'p3', 1, 5);
  putCard(state, 'p4', 1, 6);
  return state;
}

function graceFixture() {
  const state = fixture();
  state.players[1].calledCambio = true;
  return Object.assign(state, {
    phase: 'finalRound', cambioCalledBy: 'p2', turn: null, turnStep: null, finalMatchGraceDeadline: 6000,
  });
}

for (const elapsed of [0, 999, 1000, 1001]) {
  test(`final self-match at ${elapsed} ms uses a strict deadline`, () => {
    const state = graceFixture();
    const now = () => 5000 + elapsed;
    const match = () => attemptMatch(state, 'p3', target('p3'), Math.random, now);
    if (elapsed < 1000) assert.equal(match().result.outcome, 'won');
    else rejectsUnchanged(state, match, 'MATCH_NOT_AVAILABLE');
    assert.equal(isFinalMatchingComplete(state, now), elapsed >= 1000);
    assert.equal(state.finalMatchGraceDeadline, 6000);
  });
}

test('a missing discard blocks grace and a missing deadline cannot finish a round', () => {
  const state = graceFixture();
  state.discardPile = { cards: [], topMatchStatus: null };
  rejectsUnchanged(state, () => attemptMatch(state, 'p3', target('p3'), Math.random, () => 5000), 'MATCH_NOT_AVAILABLE');
  state.finalMatchGraceDeadline = null;
  assert.equal(isFinalMatchingComplete(state), false);
  assert.equal(isFinalMatchingComplete(fixture()), false);
});

test('expiry waits for both the accepted gift and its automatic penalty', () => {
  const state = graceFixture();
  const expired = () => 6000;
  const gift = state.players[1].hand[0].card;
  const penalty = state.deck.cards.at(-1);
  attemptMatch(state, 'p2', target('p3'), Math.random, () => 5999);
  assert.equal(isFinalMatchingComplete(state, expired), false);
  rejectsUnchanged(state, () => chooseCardToGive(state, 'p2', target('p1')), 'INVALID_GIFT_TARGET');
  assert.equal(isFinalMatchingComplete(state, expired), false);
  assert.equal(chooseCardToGive(state, 'p2', target('p2')).kind, 'settled');
  const hand = state.players[2].hand;
  assert.equal(hand.find(slot => slot.handSlotId === 1).card, gift);
  assert.equal(hand.find(slot => slot.handSlotId === 5).card, penalty);
  assert.equal(isFinalMatchingComplete(state, expired), true);
  assert.equal(state.phase, 'finalRound');
  assert.equal(state.turn, null);
  assert.deepEqual(state.winners, []);
});

function resizeHand(state, player, count) {
  state.deck.cards.unshift(...player.hand.map(slot => slot.card));
  player.hand = Array.from({ length: count }, (_, i) => ({ handSlotId: i + 1, card: state.deck.cards.pop() }));
}

function startGift(state = fixture()) {
  const removed = state.players[2].hand[0].card;
  const result = attemptMatch(state, 'p2', target('p3'));
  assert.equal(result.result.outcome, 'won');
  assert.equal(result.result.giftRequired, true);
  assert.equal(result.penalty, null);
  assert.equal(result.recovery, null);
  assert.deepEqual(state.pendingMatch, { matcherPlayerId: 'p2', recipientPlayerId: 'p3', stage: 'awaitingGift' });
  return { state, result, removed };
}

test('the caller can still match an opponent and give them a card during final turns', () => {
  const state = fixture();
  state.phase = 'finalRound';
  state.cambioCalledBy = 'p2';
  state.players[1].calledCambio = true;
  startGift(state);
  const gift = chooseCardToGive(state, 'p2', target('p2'));
  assert.equal(gift.kind, 'settled');
  assert.equal(gift.penalty.target.playerId, 'p3');
  assert.equal(state.turn, 'p1');
});

test('the turn holder can call while giving a card, but must settle before drawing', () => {
  const state = fixture();
  state.turn = 'p2';
  startGift(state);
  const expected = structuredClone(state);
  expected.cambioCalledBy = 'p2';
  expected.players[1].calledCambio = true;
  callCambio(state, 'p2');
  assert.deepEqual(state, expected);
  rejectsUnchanged(state, () => drawCard(state, 'p2', { source: 'deck' }), 'MATCH_RESOLVING');
  const result = chooseCardToGive(state, 'p2', target('p2'));
  assert.equal(result.kind, 'settled');
  assert.equal(result.penalty.target.playerId, 'p3');
  assert.equal(state.pendingMatch, null);
  drawCard(state, 'p2', { source: 'deck' });
  assert.equal(state.cambioCalledBy, 'p2');
  assert.equal(state.players[1].calledCambio, true);
});

test('an off-turn giver cannot call and the turn holder must wait for their gift', () => {
  const { state } = startGift();
  rejectsUnchanged(state, () => callCambio(state, 'p2'), 'NOT_YOUR_TURN');
  rejectsUnchanged(state, () => callCambio(state, 'p1'), 'MATCH_RESOLVING');
  chooseCardToGive(state, 'p2', target('p2'));
  callCambio(state, 'p1');
  assert.equal(state.cambioCalledBy, 'p1');
});

test('opponent win requires a gift, then adds gift before penalty into current vacancies without advancing', () => {
  const state = fixture();
  // Leave another vacancy so the penalty must fill it before extending the hand.
  state.deck.cards.unshift(state.players[2].hand.splice(2, 1)[0].card);
  const originals = new Set(allCards(state));
  const { removed } = startGift(state);
  const giver = state.players[1];
  const recipient = state.players[2];
  const gift = giver.hand[1].card;
  const penalty = state.deck.cards.at(-1);
  const result = chooseCardToGive(state, 'p2', target('p2', 2));
  assert.deepEqual(result, {
    kind: 'settled', from: { playerId: 'p2', handSlotId: 2 }, to: { playerId: 'p3', handSlotId: 1 },
    penalty: { target: { playerId: 'p3', handSlotId: 3 }, handLimitWarning: false },
  });
  assert.equal(recipient.hand.find(slot => slot.handSlotId === 1).card, gift);
  assert.equal(recipient.hand.find(slot => slot.handSlotId === 3).card, penalty);
  assert.equal(giver.hand.some(slot => slot.handSlotId === 2), false);
  assert.equal(state.pendingMatch, null);
  assert.equal(state.turn, 'p1');
  assert.equal(state.turnStep, 'awaitingDraw');
  assert.deepEqual(state.matchAttemptedBy, new Set(['p2']));
  assert.equal(state.discardPile.cards.at(-1), removed);
  assert.deepEqual(new Set(allCards(state)), originals);
  assert.equal(allCards(state).length, 108);
  rejectsUnchanged(state, () => chooseCardToGive(state, 'p2', target('p2')), 'GIFT_NOT_AVAILABLE');
  drawCard(state, 'p1', { source: 'deck' });
  assert.equal(state.turn, 'p1');
  assert.equal(state.turnStep, 'awaitingDrawnCardResolution');
});

test('an empty matcher gives nothing and the recipient is penalized automatically', () => {
  for (const pendingDraw of [false, true]) {
    const state = fixture();
    resizeHand(state, state.players[1], 0);
    if (pendingDraw) drawCard(state, 'p1', { source: 'deck' });
    const held = state.players[0].drawnCard;
    const penalty = state.deck.cards.at(-1);
    const result = attemptMatch(state, 'p2', target('p3'));
    assert.equal(result.result.giftRequired, false);
    assert.deepEqual(result.penalty, { target: { playerId: 'p3', handSlotId: 1 }, handLimitWarning: false });
    assert.equal(result.recovery, null);
    assert.equal(state.players[2].hand.find(slot => slot.handSlotId === 1).card, penalty);
    assert.equal(state.players[0].drawnCard, held);
    assert.equal(state.pendingMatch, null);
    assert.equal(state.turn, 'p1');
    assert.equal(state.turnStep, pendingDraw ? 'awaitingDrawnCardResolution' : 'awaitingDraw');
  }
});

test('self wins, later correct flips, and exposed-top flips never create a gift or penalty', () => {
  for (const outcome of ['won', 'sameRankNoEffect', 'ineligible']) {
    const state = fixture();
    putCard(state, 'p2', 1, 5, 'diamonds');
    state.discardPile.topMatchStatus = outcome === 'won' ? 'eligible' : outcome === 'sameRankNoEffect' ? 'matched' : 'exposed';
    const deck = [...state.deck.cards];
    const result = attemptMatch(state, 'p2', target('p2'));
    assert.equal(result.result.outcome, outcome);
    assert.equal(result.result.giftRequired, false);
    assert.equal(result.penalty, null);
    assert.equal(result.recovery, null);
    assert.deepEqual(state.deck.cards, deck);
    assert.equal(state.pendingMatch, null);
  }
});

test('wrong attempts penalize the matcher directly, including when flipping an opponent card', () => {
  for (const owner of ['p2', 'p4']) {
    const state = fixture();
    putCard(state, owner, 1, 6, 'hearts');
    const card = state.players.find(player => player.id === owner).hand[0].card;
    const penalty = state.deck.cards.at(-1);
    const result = attemptMatch(state, 'p2', target(owner));
    assert.equal(result.result.outcome, 'wrong');
    assert.equal(result.result.giftRequired, false);
    assert.deepEqual(result.penalty, { target: { playerId: 'p2', handSlotId: 5 }, handLimitWarning: false });
    assert.equal(state.players[1].hand.find(slot => slot.handSlotId === 5).card, penalty);
    assert.equal(state.players.find(player => player.id === owner).hand[0].card, card);
    assert.equal(state.pendingMatch, null);
    assert.equal(allCards(state).length, 108);
    rejectsUnchanged(state, () => attemptMatch(state, 'p2', target(owner, 2)), 'MATCH_NOT_AVAILABLE');
  }
});

test('invalid gift choices reject immutably and leave mandatory settlement available for retry', () => {
  const { state } = startGift();
  for (const payload of [null, undefined, [], {}, { target: [] }, target('p3'), target('p2', 8), target('p2', '1'), target('p2', 1.5)]) {
    rejectsUnchanged(state, () => chooseCardToGive(state, 'p2', payload), 'INVALID_GIFT_TARGET');
  }
  rejectsUnchanged(state, () => chooseCardToGive(state, 'observer', target('p2')), 'NOT_IN_ROOM');
  for (const id of ['p1', 'p3', 'p4']) {
    rejectsUnchanged(state, () => chooseCardToGive(state, id, target(id)), 'GIFT_NOT_AVAILABLE');
  }
  state.players[1].connected = false;
  rejectsUnchanged(state, () => chooseCardToGive(state, 'p2', target('p2')), 'NOT_IN_ROOM');
  state.players[1].connected = true;
  for (const phase of ['waitingForPlayers', 'memorization', 'roundOver']) {
    state.phase = phase;
    rejectsUnchanged(state, () => chooseCardToGive(state, 'p2', target('p2')), 'GIFT_NOT_AVAILABLE');
  }
  state.phase = 'active';
  assert.equal(chooseCardToGive(state, 'p2', target('p2')).kind, 'settled');
});

test('gift settlement blocks all turn actions but permits other unused players to match', () => {
  const { state } = startGift();
  const actions = [
    () => drawCard(state, 'p1', { source: 'deck' }),
    () => discardDrawnCard(state, 'p1'),
    () => swapDrawnCard(state, 'p1', target('p1')),
    () => usePower(state, 'p1'),
    () => choosePowerTargets(state, 'p1', {}),
    () => choosePowerSwap(state, 'p1', {}),
    () => finishPowerPeek(state, 'p1'),
    () => skipPower(state, 'p1'),
  ];
  for (const action of actions) rejectsUnchanged(state, action, 'MATCH_RESOLVING');
  rejectsUnchanged(state, () => attemptMatch(state, 'p2', target('p4')), 'MATCH_NOT_AVAILABLE');
  const pending = structuredClone(state.pendingMatch);
  const result = attemptMatch(state, 'p4', target('p4'));
  assert.equal(result.result.outcome, 'wrong');
  assert.equal(state.players[3].hand.length, 5);
  assert.deepEqual(state.pendingMatch, pending);
  assert.deepEqual(state.matchAttemptedBy, new Set(['p2', 'p4']));
  assert.equal(chooseCardToGive(state, 'p2', target('p2')).kind, 'settled');
  assert.deepEqual(state.matchAttemptedBy, new Set(['p2', 'p4']));
});

test('a later correct attempt cannot replace the pending gift or trigger another penalty', () => {
  const state = fixture();
  putCard(state, 'p4', 1, 5, 'diamonds');
  startGift(state);
  const before = structuredClone(state);
  const result = attemptMatch(state, 'p4', target('p4'));
  assert.equal(result.result.outcome, 'sameRankNoEffect');
  assert.equal(result.result.giftRequired, false);
  assert.equal(result.penalty, null);
  assert.deepEqual(state, { ...before, matchAttemptedBy: new Set(['p2', 'p4']) });
});

test('intervening recipient penalties change gift vacancies and capacity at submission time', () => {
  for (const count of [6, 7]) {
    const state = fixture();
    resizeHand(state, state.players[2], count);
    putCard(state, 'p3', 1, 5);
    putCard(state, 'p3', 2, 6, 'hearts');
    startGift(state);
    assert.equal(attemptMatch(state, 'p3', target('p3', 2)).result.outcome, 'wrong');
    // The recipient's own penalty reused the winning removal's slot 1.
    assert.ok(state.players[2].hand.some(slot => slot.handSlotId === 1));
    const before = structuredClone(state);
    const result = chooseCardToGive(state, 'p2', target('p2'));
    if (count === 6) {
      assert.deepEqual(result.to, { playerId: 'p3', handSlotId: 7 });
      assert.deepEqual(result.penalty, { target: { playerId: 'p3', handSlotId: 8 }, handLimitWarning: true });
      assert.equal(state.pendingMatch, null);
    } else {
      assert.deepEqual(result, { kind: 'overflow', playerId: 'p3' });
      assert.deepEqual(state, before);
    }
  }
});

test('a penalty using the last available deck card makes later gift settlement fail without a transfer', () => {
  const { state } = startGift();
  state.deck.cards = state.deck.cards.slice(-1);
  assert.equal(attemptMatch(state, 'p4', target('p4')).penalty.target.playerId, 'p4');
  const before = structuredClone(state);
  assert.deepEqual(chooseCardToGive(state, 'p2', target('p2')), { kind: 'penaltyUnavailable' });
  assert.deepEqual(state, before);
});

test('gift settlement can refill an emptied deck while preserving the top two discards', () => {
  const { state } = startGift();
  state.discardPile.cards.unshift(...state.deck.cards.splice(-3));
  state.deck.cards = [];
  const topTwo = state.discardPile.cards.slice(-2);
  const originals = new Set(allCards(state));
  assert.equal(chooseCardToGive(state, 'p2', target('p2'), () => 0).kind, 'settled');
  assert.deepEqual(state.discardPile.cards, topTwo);
  assert.deepEqual(new Set(allCards(state)), originals);
});

test('failed automatic penalties retain the accepted flip/result and report recovery without adding cards', () => {
  for (const [emptyMatcher, failure] of [[false, 'overflow'], [false, 'penaltyUnavailable'], [true, 'penaltyUnavailable']]) {
    const state = fixture();
    if (emptyMatcher) resizeHand(state, state.players[1], 0);
    else {
      if (failure === 'overflow') resizeHand(state, state.players[1], 8);
      putCard(state, 'p2', 1, 6);
    }
    if (failure === 'penaltyUnavailable') state.deck.cards = [];
    const penalized = state.players[emptyMatcher ? 2 : 1];
    const count = penalized.hand.length;
    const result = attemptMatch(state, 'p2', target(emptyMatcher ? 'p3' : 'p2'));
    assert.equal(result.result.outcome, emptyMatcher ? 'won' : 'wrong');
    assert.equal(result.flip.faceUp, true);
    assert.equal(result.penalty, null);
    assert.deepEqual(result.recovery, failure === 'overflow' ? { kind: failure, playerId: 'p2' } : { kind: failure });
    assert.equal(penalized.hand.length, count - Number(emptyMatcher));
    assert.equal(state.pendingMatch, null);
    assert.deepEqual(state.matchAttemptedBy, new Set(['p2']));
  }
});

test('wrong penalties signal an eighth-card warning without consuming the pending deck draw', () => {
  const state = fixture();
  resizeHand(state, state.players[1], 7);
  putCard(state, 'p2', 1, 6);
  drawCard(state, 'p1', { source: 'deck' });
  const held = state.players[0].drawnCard;
  const result = attemptMatch(state, 'p2', target('p2'));
  assert.equal(result.penalty.handLimitWarning, true);
  assert.equal(state.players[1].hand.length, 8);
  assert.equal(state.players[0].drawnCard, held);
  assert.equal(state.turnStep, 'awaitingDrawnCardResolution');
});

test('settlement retains pending card ownership/source and resumes resolution rather than advancing', () => {
  for (const source of ['deck', 'discard']) {
    const state = fixture();
    drawCard(state, 'p1', { source: 'deck' });
    // Inject the discard source to check settlement invariants independently of match eligibility:
    // a real discard draw exposes an older top, so cannot itself start an opponent win.
    state.players[0].drawnFrom = source;
    startGift(state);
    const before = structuredClone(state.players[0]);
    assert.equal(chooseCardToGive(state, 'p2', target('p2')).kind, 'settled');
    assert.deepEqual(state.players[0], before);
    assert.equal(state.turn, 'p1');
    assert.equal(state.turnStep, 'awaitingDrawnCardResolution');
    assert.equal(state.pendingPower, null);
    assert.deepEqual(state.matchAttemptedBy, new Set(['p2']));
    swapDrawnCard(state, 'p1', target('p1'));
    assert.equal(state.turn, 'p2');
    assert.equal(state.turnStep, 'awaitingDraw');
  }
});
