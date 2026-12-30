import assert from 'node:assert/strict';
import test from 'node:test';
import { completeRound } from '../../src/game/roundCompletion.js';
import { readyPlayer, unreadyPlayer, dealIfReady } from '../../src/game/setup.js';
import { activeGame } from '../helpers/activeGame.js';

function finishedGame() {
  const state = activeGame();
  Object.assign(state, {
    phase: 'finalRound', turn: null, turnStep: null,
    cambioCalledBy: 'p1', finalMatchGraceDeadline: 0,
  });
  state.players[0].calledCambio = true;
  assert.ok(completeRound(state));
  return state;
}

test('readying after scoring changes only the requesting player’s ready mark', () => {
  const state = finishedGame();
  const expected = structuredClone(state);
  expected.players[1].isReady = true;

  assert.equal(readyPlayer(state, 'p2'), true);
  assert.deepEqual(state, expected);
});

test('a duplicate Ready after scoring returns false and changes nothing', () => {
  const state = finishedGame();
  readyPlayer(state, 'p2');
  const before = structuredClone(state);

  assert.equal(readyPlayer(state, 'p2'), false);
  assert.deepEqual(state, before);
});

test('a disconnected player cannot ready for a rematch', () => {
  const state = finishedGame();
  state.players[1].connected = false;
  const before = structuredClone(state);

  assert.throws(() => readyPlayer(state, 'p2'), { code: 'READY_NOT_AVAILABLE' });
  assert.deepEqual(state, before);
});

test('players can withdraw before the fourth ready mark without losing results', () => {
  const state = finishedGame();
  const result = state.completedResult;
  for (const player of state.players.slice(0, 3)) readyPlayer(state, player.id);
  assert.equal(dealIfReady(state), false);
  assert.equal(unreadyPlayer(state, 'p2'), true);
  assert.equal(unreadyPlayer(state, 'p2'), false);
  assert.deepEqual(state.players.map(player => player.isReady), [true, false, true, false]);
  assert.equal(state.completedResult, result);
  assert.equal(state.phase, 'roundOver');
});

test('four connected players can redeal once, keeping seats and the configured grace duration', () => {
  const state = finishedGame();
  state.finalMatchGraceMs = 2468;
  const identities = () => state.players.map(({ id, seatId, displayName }) => ({ id, seatId, displayName }));
  const original = identities();
  for (const player of state.players) readyPlayer(state, player.id);
  assert.throws(() => unreadyPlayer(state, 'p1'), { code: 'READY_NOT_AVAILABLE' });
  assert.equal(dealIfReady(state), true);
  assert.equal(state.phase, 'memorization');
  assert.equal(state.finalMatchGraceMs, 2468);
  assert.deepEqual(identities(), original);
  assert.equal(state.completedResult, null);
  assert.deepEqual(state.winners, []);
  assert.equal(state.cambioCalledBy, null);
  assert.equal(state.turn, null);
  assert.equal(state.deck.cards.length, 92);
  for (const player of state.players) {
    assert.equal(player.hand.length, 4);
    assert.equal(player.score, 0);
    assert.equal(player.isReady, false);
  }
  assert.equal(dealIfReady(state), false);
});
