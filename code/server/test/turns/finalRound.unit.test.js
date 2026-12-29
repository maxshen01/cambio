// Exercise clockwise progression and every route into the final matching window.
import assert from 'node:assert/strict';
import test from 'node:test';
import { callCambio, drawCard, discardDrawnCard, swapDrawnCard } from '../../src/game/turns/actions.js';
import { usePower, choosePowerTargets, finishPowerPeek, skipPower, choosePowerSwap } from '../../src/game/turns/powers.js';
import { attemptMatch } from '../../src/game/matchSettlement.js';
import { activeGame, drawnPower, rejectsUnchanged } from '../helpers/activeGame.js';

const slot = playerId => ({ playerId, handSlotId: 1 });
const pair = { first: slot('p1'), second: slot('p3') };

function expectGrace(state) {
  assert.equal(state.phase, 'finalRound');
  assert.equal(state.turn, null);
  assert.equal(state.turnStep, null);
  assert.equal(state.finalMatchGraceDeadline, 6000);
  assert.equal(state.pendingPower, null);
  assert.ok(state.players.every(player => player.drawnCard === null));
}

for (const caller of ['p1', 'p2', 'p3', 'p4']) {
  test(`one turn per seat starting with ${caller}, regardless of player array order`, t => {
    t.mock.method(Date, 'now', () => 5000);
    const state = activeGame();
    state.players.reverse();
    state.turn = caller;
    callCambio(state, caller);
    for (let offset = 0; offset < 4; offset++) {
      const id = 'p' + ((Number(caller[1]) - 1 + offset) % 4 + 1);
      assert.equal(state.phase, offset === 0 ? 'active' : 'finalRound');
      assert.equal(state.turn, id);
      assert.equal(state.turnStep, 'awaitingDraw');
      assert.equal(state.finalMatchGraceDeadline, null);
      const index = state.deck.cards.findIndex(card => !card.power);
      state.deck.cards.push(...state.deck.cards.splice(index, 1));
      drawCard(state, id, { source: 'deck' });
      discardDrawnCard(state, id);
    }
    expectGrace(state);
    rejectsUnchanged(state, () => drawCard(state, caller, { source: 'deck' }), 'NOT_YOUR_TURN');
    attemptMatch(state, caller, { target: slot(caller) });
    assert.deepEqual(state.matchAttemptedBy, new Set([caller]));
  });
}

function lastTurn(state) {
  state.phase = 'finalRound';
  state.cambioCalledBy = 'p2';
  state.players[1].calledCambio = true;
  return state;
}

for (const [name, rank, resolve] of [
  ['deck replacement', 7, state => swapDrawnCard(state, 'p1', { target: slot('p1') })],
  ['skipped offer', 7, state => skipPower(state, 'p1')],
  ['Jack swap', 11, state => {
    usePower(state, 'p1');
    choosePowerTargets(state, 'p1', pair);
  }],
  ['completed peek', 7, state => {
    usePower(state, 'p1');
    choosePowerTargets(state, 'p1', { peekTarget: slot('p1') });
    finishPowerPeek(state, 'p1');
  }],
  ['post-peek swap', 12, state => {
    usePower(state, 'p1');
    choosePowerTargets(state, 'p1', { peekTargets: [slot('p1')] });
    finishPowerPeek(state, 'p1');
    assert.equal(state.finalMatchGraceDeadline, null);
    choosePowerSwap(state, 'p1', pair);
  }],
]) {
  test(`last turn ends with ${name}`, t => {
    t.mock.method(Date, 'now', () => 5000);
    const state = lastTurn(drawnPower(rank, 'p1', 'clubs'));
    resolve(state);
    expectGrace(state);
  });
}

for (const empty of [false, true]) {
  test(`last discard pickup with ${empty ? 'automatic placement' : 'replacement'}`, t => {
    t.mock.method(Date, 'now', () => 5000);
    const state = lastTurn(activeGame());
    if (empty) state.deck.cards.push(...state.players[0].hand.splice(0).map(item => item.card));
    state.discardPile.cards.push(state.deck.cards.pop(), state.deck.cards.pop());
    state.discardPile.topMatchStatus = 'eligible';
    state.matchAttemptedBy.add('p4');
    drawCard(state, 'p1', { source: 'discard' });
    if (!empty) swapDrawnCard(state, 'p1', { target: slot('p1') });
    expectGrace(state);
    assert.equal(state.discardPile.topMatchStatus, empty ? 'exposed' : 'eligible');
    assert.equal(state.matchAttemptedBy.has('p4'), empty);
    if (empty) {
      rejectsUnchanged(state, () => attemptMatch(state, 'p4', { target: slot('p2') }), 'MATCH_NOT_AVAILABLE');
      const action = attemptMatch(state, 'p3', { target: slot('p2') });
      assert.equal(action.result.outcome, 'ineligible');
      assert.equal(action.penalty, null);
      assert.deepEqual(state.matchAttemptedBy, new Set(['p4', 'p3']));
    }
  });
}
