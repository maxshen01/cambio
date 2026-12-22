// Match decisions and allowance boundaries, without settlement or socket handlers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveMatchAttempt } from '../../src/game/matching.js';
import { createGameState, resetSetup } from '../../src/game/state.js';
import { resetAbortedGame } from '../../src/game/recovery.js';
import { dealIfReady } from '../../src/game/setup.js';
import { drawCard, discardDrawnCard, swapDrawnCard } from '../../src/game/turns/actions.js';
import { startPowerResolution, usePower, choosePowerTargets, finishPowerPeek, choosePowerSwap, skipPower } from '../../src/game/turns/powers.js';
import { addPenaltyCard, giveCardWithPenalty } from '../../src/game/handAdditions.js';
import { activeGame, allCards, drawnPower, rejectsUnchanged } from '../helpers/activeGame.js';

const target = (playerId = 'p1', handSlotId = 1) => ({ target: { playerId, handSlotId } });

function putCard(state, playerId, handSlotId, rank, suit) {
  const index = state.deck.cards.findIndex(card => card.rank === rank && (!suit || card.suit === suit));
  assert.ok(index >= 0);
  const slot = state.players.find(player => player.id === playerId).hand.find(slot => slot.handSlotId === handSlotId);
  [slot.card, state.deck.cards[index]] = [state.deck.cards[index], slot.card];
  return slot.card;
}

function matchingGame(rank = 5, suit = 'clubs') {
  const state = activeGame();
  const index = state.deck.cards.findIndex(card => card.rank === rank && card.suit === suit);
  state.discardPile.cards.push(...state.deck.cards.splice(index, 1));
  state.discardPile.topMatchStatus = 'eligible';
  return state;
}

test('new rooms own independent attempt sets', () => {
  const first = createGameState();
  const second = createGameState();
  assert.deepEqual(first.matchAttemptedBy, new Set());
  first.matchAttemptedBy.add('p1');
  assert.deepEqual(second.matchAttemptedBy, new Set());
});

test('a winning self or opponent flip moves the physical card onto the pile without advancing', () => {
  for (const owner of ['p1', 'p2']) {
    const state = matchingGame();
    const card = putCard(state, owner, 1, 5, 'hearts');
    const originals = new Set(allCards(state));
    const before = structuredClone(state);
    const decision = resolveMatchAttempt(state, 'p1', target(owner));
    assert.deepEqual(decision, {
      flip: { playerId: owner, handSlotId: 1, faceUp: true, cardId: card.cardId },
      result: { target: { playerId: owner, handSlotId: 1 }, whoFlipped: 'p1', outcome: 'won' },
    });
    assert.equal(state.players.find(player => player.id === owner).hand.some(slot => slot.handSlotId === 1), false);
    assert.deepEqual(state.discardPile.cards, [...before.discardPile.cards, card]);
    assert.equal(state.discardPile.cards.at(-1), card);
    assert.equal(state.discardPile.topMatchStatus, 'matched');
    for (const key of ['turn', 'turnStep', 'pendingPower', 'pendingMatch']) assert.deepEqual(state[key], before[key]);
    assert.deepEqual(state.matchAttemptedBy, new Set(['p1']));
    assert.ok(allCards(state).every(item => originals.has(item)));
    assert.equal(allCards(state).length, 108);
    assert.deepEqual(new Set(allCards(state)), originals);
    assert.deepEqual(state.players.find(player => player.id === owner).hand.map(slot => slot.handSlotId), [2, 3, 4]);
  }
});

test('a matched duplicate face remains drawable and exposes the previous physical card', () => {
  const state = matchingGame();
  const previous = state.discardPile.cards.at(-1);
  const duplicate = putCard(state, 'p2', 1, 5, 'clubs');
  assert.notEqual(previous, duplicate);
  assert.equal(previous.cardId, duplicate.cardId);
  state.matchAttemptedBy.add('p3');
  resolveMatchAttempt(state, 'p2', target('p2'));
  drawCard(state, 'p1', { source: 'discard' });
  assert.equal(state.players[0].drawnCard, duplicate);
  assert.equal(state.discardPile.cards.at(-1), previous);
  assert.equal(state.discardPile.topMatchStatus, 'exposed');
  assert.deepEqual(state.matchAttemptedBy, new Set(['p3', 'p2']));
  assert.equal(resolveMatchAttempt(state, 'p4', target('p4')).result.outcome, 'ineligible');
});

test('a winning placement refills a low deck and protects both top cards', () => {
  const state = matchingGame(7);
  const previous = state.discardPile.cards.at(-1);
  const winner = putCard(state, 'p1', 1, 7, 'hearts');
  const older = state.deck.cards.splice(0, state.deck.cards.length - 2);
  state.discardPile.cards.unshift(...older);
  resolveMatchAttempt(state, 'p1', target(), () => 0);
  assert.equal(state.discardPile.cards.length, 2);
  assert.equal(state.discardPile.cards[0], previous);
  assert.equal(state.discardPile.cards[1], winner);
  assert.ok(older.every(card => state.deck.cards.includes(card)));
  assert.equal(state.pendingPower, null);
  assert.equal(state.discardPile.topMatchStatus, 'matched');
});

test('matching uses printed rank for red/black queens and kings, and both joker faces', () => {
  for (const [rank, topSuit, handSuit] of [[12, 'clubs', 'hearts'], [13, 'spades', 'diamonds'], [0, 'joker', 'joker']]) {
    const state = matchingGame(rank, topSuit);
    if (rank === 0) {
      const index = state.deck.cards.findIndex(card => card.cardId === 54);
      const slot = state.players[0].hand[0];
      [slot.card, state.deck.cards[index]] = [state.deck.cards[index], slot.card];
      assert.equal(state.discardPile.cards.at(-1).cardId, 53);
    } else putCard(state, 'p1', 1, rank, handSuit);
    assert.equal(resolveMatchAttempt(state, 'p1', target()).result.outcome, 'won');
  }
});

test('arrival order decides one winner; later correct flips have no effect and wrong flips still report wrong', () => {
  for (const first of ['p1', 'p2']) {
    const second = first === 'p1' ? 'p2' : 'p1';
    const state = matchingGame();
    putCard(state, 'p3', 1, 5, 'hearts');
    putCard(state, 'p3', 2, 5, 'diamonds');
    putCard(state, 'p3', 3, 6, 'clubs');
    assert.equal(resolveMatchAttempt(state, first, target('p3')).result.outcome, 'won');
    rejectsUnchanged(state, () => resolveMatchAttempt(state, second, target('p3')), 'INVALID_MATCH_TARGET');
    const before = structuredClone(state);
    assert.equal(resolveMatchAttempt(state, second, target('p3', 2)).result.outcome, 'sameRankNoEffect');
    assert.deepEqual(state.players, before.players);
    assert.equal(resolveMatchAttempt(state, 'p4', target('p3', 3)).result.outcome, 'wrong');
    assert.deepEqual(state.players, before.players);
    assert.deepEqual(state.discardPile, before.discardPile);
    assert.deepEqual(state.matchAttemptedBy, new Set([first, second, 'p4']));
    assert.equal(allCards(state).length, 108);
  }
});

test('all accepted outcomes consume the allowance for same-slot and different-slot retries', () => {
  for (const outcome of ['won', 'wrong', 'sameRankNoEffect', 'ineligible']) {
    const state = matchingGame();
    putCard(state, 'p2', 1, outcome === 'wrong' ? 6 : 5, 'hearts');
    state.discardPile.topMatchStatus = outcome === 'sameRankNoEffect' ? 'matched' : outcome === 'ineligible' ? 'exposed' : 'eligible';
    const result = resolveMatchAttempt(state, 'p1', target('p2'));
    assert.equal(result.result.outcome, outcome);
    for (const slot of [1, 2]) rejectsUnchanged(state, () => resolveMatchAttempt(state, 'p1', target('p2', slot)), 'MATCH_NOT_AVAILABLE');
    assert.deepEqual(state.matchAttemptedBy, new Set(['p1']));
  }
});

test('exposed older tops are ineligible regardless of rank and preserve all hands and piles', () => {
  for (const rank of [5, 6]) {
    const state = matchingGame();
    state.discardPile.cards.push(state.deck.cards.pop());
    putCard(state, 'p2', 1, rank, 'hearts');
    drawCard(state, 'p1', { source: 'discard' });
    const before = structuredClone(state);
    assert.equal(resolveMatchAttempt(state, 'p2', target('p2')).result.outcome, 'ineligible');
    assert.deepEqual(state, { ...before, matchAttemptedBy: new Set(['p2']) });
  }
});

test('membership, phase, pile, allowance, and malformed/empty targets reject without consuming an attempt', () => {
  const state = matchingGame();
  rejectsUnchanged(state, () => resolveMatchAttempt(state, 'outsider', target()), 'NOT_IN_ROOM');
  state.players[0].connected = false;
  rejectsUnchanged(state, () => resolveMatchAttempt(state, 'p1', target()), 'NOT_IN_ROOM');
  state.players[0].connected = true;
  for (const phase of ['deal', 'finalRound', 'roundOver', 'gameAborted']) {
    state.phase = phase;
    rejectsUnchanged(state, () => resolveMatchAttempt(state, 'p1', target()), 'MATCH_NOT_AVAILABLE');
  }
  state.phase = 'active';
  for (const payload of [null, undefined, [], {}, { target: [] }, { target: null }, target('missing'), target('p1', 8), target('p1', '1'), target('p1', 1.5), target('p1', 0), target('p1', 9)]) {
    rejectsUnchanged(state, () => resolveMatchAttempt(state, 'p1', payload), 'INVALID_MATCH_TARGET');
  }
  const discard = state.discardPile.cards.pop();
  state.discardPile.topMatchStatus = null;
  rejectsUnchanged(state, () => resolveMatchAttempt(state, 'p1', target()), 'MATCH_NOT_AVAILABLE');
  state.discardPile.cards.push(discard);
  state.discardPile.topMatchStatus = 'eligible';
  assert.ok(resolveMatchAttempt(state, 'p1', target()).flip.faceUp);
  assert.deepEqual(state.matchAttemptedBy, new Set(['p1']));
});

for (const source of ['deck', 'discard']) {
  test(source + ' drawer cannot match any hand, but another player can target the drawer', () => {
    const state = matchingGame();
    if (source === 'discard') state.discardPile.cards.push(state.deck.cards.pop());
    drawCard(state, 'p1', { source });
    for (const owner of ['p1', 'p2']) {
      rejectsUnchanged(state, () => resolveMatchAttempt(state, 'p1', target(owner)), 'MATCH_NOT_AVAILABLE');
    }
    resolveMatchAttempt(state, 'p2', target('p1'));
    assert.deepEqual(state.matchAttemptedBy, new Set(['p2']));
  });
}

test('winning removal may empty a hand without compacting slots or changing its pending draw', () => {
  const state = matchingGame();
  const player = state.players[0];
  const card = putCard(state, 'p1', 1, 5, 'hearts');
  state.deck.cards.push(...player.hand.splice(1).map(slot => slot.card));
  player.drawnCard = state.deck.cards.pop();
  player.drawnFrom = 'discard';
  state.turnStep = 'awaitingDrawnCardResolution';
  const held = player.drawnCard;
  assert.equal(resolveMatchAttempt(state, 'p2', target()).result.outcome, 'won');
  assert.deepEqual(player.hand, []);
  assert.equal(player.drawnCard, held);
  assert.equal(player.drawnFrom, 'discard');
  assert.equal(allCards(state).length, 108);
  assert.equal(state.discardPile.cards.at(-1), card);
});

function powerStage(rank, stage) {
  const state = drawnPower(rank);
  if (stage === 'offer') return state;
  startPowerResolution(state, 'p1');
  if (stage === 'awaitingChoice') return state;
  usePower(state, 'p1');
  if (stage === 'awaitingTargets') return state;
  choosePowerTargets(state, 'p1', rank === 7 ? { peekTarget: target().target }
    : rank === 9 ? { peekTarget: target('p2').target }
      : { peekTargets: rank === 12 ? [target().target] : [target().target, target('p2').target] });
  if (stage === 'awaitingSwap') finishPowerPeek(state, 'p1');
  return state;
}

test('every applicable stage of all five powers blocks matching, while unactivated offers permit it', () => {
  for (const rank of [7, 9, 11, 12, 13]) {
    const stages = ['offer', 'awaitingChoice', 'awaitingTargets', ...(rank !== 11 ? ['awaitingPeekDone'] : []), ...(rank >= 12 ? ['awaitingSwap'] : [])];
    for (const stage of stages) {
      const state = powerStage(rank, stage);
      if (stage === 'offer') {
        assert.ok(resolveMatchAttempt(state, 'p2', target('p3')).flip.faceUp);
      } else {
        rejectsUnchanged(state, () => resolveMatchAttempt(state, 'p2', target('p3')), 'MATCH_NOT_AVAILABLE');
        assert.deepEqual(state.matchAttemptedBy, new Set());
      }
    }
  }
});

test('unused players may match during pending gifts while the underlying turn and draw remain intact', () => {
  for (const source of [null, 'deck', 'discard']) {
    const state = matchingGame();
    if (source === 'discard') state.discardPile.cards.push(state.deck.cards.pop());
    if (source) drawCard(state, 'p1', { source });
    state.pendingMatch = { matcherPlayerId: 'p2', recipientPlayerId: 'p3', stage: 'awaitingGift' };
    state.matchAttemptedBy.add('p2');
    const before = structuredClone(state);
    resolveMatchAttempt(state, 'p4', target('p3'));
    assert.deepEqual(state.pendingMatch, before.pendingMatch);
    assert.equal(state.turn, before.turn);
    assert.equal(state.turnStep, before.turnStep);
    assert.deepEqual(state.players[0], before.players[0]);
    rejectsUnchanged(state, () => resolveMatchAttempt(state, 'p2', target()), 'MATCH_NOT_AVAILABLE');
  }
});

test('draws, gifts, penalties, refill, and power activation preserve consumed allowances', () => {
  for (const source of ['deck', 'discard']) {
    const state = matchingGame();
    state.matchAttemptedBy.add('p2');
    drawCard(state, 'p1', { source });
    assert.deepEqual(state.matchAttemptedBy, new Set(['p2']));
    addPenaltyCard(state, state.players[2]);
    giveCardWithPenalty(state, state.players[2], state.players[3], 1);
    assert.deepEqual(state.matchAttemptedBy, new Set(['p2']));
  }
  const state = drawnPower(7);
  state.matchAttemptedBy.add('p2');
  usePower(state, 'p1');
  choosePowerTargets(state, 'p1', { peekTarget: target().target });
  assert.deepEqual(state.matchAttemptedBy, new Set(['p2']));
  const lowDeck = matchingGame();
  lowDeck.discardPile.cards.unshift(...lowDeck.deck.cards.splice(0, 4));
  lowDeck.deck.cards = lowDeck.deck.cards.slice(-2);
  lowDeck.matchAttemptedBy.add('p2');
  const topTwo = lowDeck.discardPile.cards.slice(-2);
  addPenaltyCard(lowDeck, lowDeck.players[2], () => 0);
  assert.deepEqual(lowDeck.matchAttemptedBy, new Set(['p2']));
  assert.deepEqual(lowDeck.discardPile.cards, topTwo);
  assert.equal(lowDeck.deck.cards.length, 4);
});

test('ordinary discards and replacements reset all allowances, including identical-face new tops', () => {
  for (const action of ['discard', 'replace']) {
    const state = matchingGame();
    const top = state.discardPile.cards.at(-1);
    const index = state.deck.cards.findIndex(card => card.cardId === top.cardId);
    const [duplicate] = state.deck.cards.splice(index, 1);
    state.deck.cards.push(duplicate);
    drawCard(state, 'p1', { source: 'deck' });
    state.matchAttemptedBy = new Set(['p1', 'p2', 'p3', 'p4']);
    if (action === 'replace') {
      // Replace with the identical face as the displaced hand card instead.
      const slot = state.players[0].hand[0];
      const handCard = slot.card;
      slot.card = duplicate;
      state.players[0].drawnCard = handCard;
      swapDrawnCard(state, 'p1', target());
    } else discardDrawnCard(state, 'p1');
    assert.equal(state.discardPile.cards.at(-1).cardId, top.cardId);
    assert.equal(state.discardPile.topMatchStatus, 'eligible');
    assert.deepEqual(state.matchAttemptedBy, new Set());
    assert.equal(state.turn, 'p2');
    resolveMatchAttempt(state, 'p2', target('p3'));
    assert.deepEqual(state.matchAttemptedBy, new Set(['p2']));
  }
});

test('every power completion and skip discards a new card and clears allowances', () => {
  for (const rank of [7, 9, 11, 12, 13]) {
    for (const stage of ['offer', 'awaitingChoice', 'awaitingTargets', ...(rank >= 12 ? ['awaitingSwap'] : [])]) {
      const state = powerStage(rank, stage);
      state.matchAttemptedBy.add('p2');
      skipPower(state, 'p1');
      assert.deepEqual(state.matchAttemptedBy, new Set());
    }
    const state = powerStage(rank, rank === 11 ? 'awaitingTargets' : 'awaitingPeekDone');
    state.matchAttemptedBy.add('p2');
    const pair = { first: target().target, second: target('p2').target };
    if (rank === 11) choosePowerTargets(state, 'p1', pair);
    else {
      finishPowerPeek(state, 'p1');
      if (rank >= 12) {
        assert.deepEqual(state.matchAttemptedBy, new Set(['p2']));
        choosePowerSwap(state, 'p1', pair);
      }
    }
    assert.deepEqual(state.matchAttemptedBy, new Set());
  }
});

test('setup reset, abort, and a fresh deal clear consumed allowances', () => {
  for (const reset of [state => resetSetup(state, state.players), resetAbortedGame]) {
    const state = matchingGame();
    state.matchAttemptedBy.add('p1');
    reset(state);
    assert.deepEqual(state.matchAttemptedBy, new Set());
  }
  const state = activeGame();
  state.phase = 'deal';
  for (const player of state.players) { player.hand = []; player.isReady = true; }
  state.matchAttemptedBy.add('p1');
  assert.equal(dealIfReady(state, () => 0), true);
  assert.deepEqual(state.matchAttemptedBy, new Set());
});
