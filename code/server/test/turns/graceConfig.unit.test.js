// Server configuration survives round resets without carrying over an expired deadline.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFinalMatchGraceMs } from '../../src/config.js';
import { createGameState } from '../../src/game/state.js';
import { resetAbortedGame } from '../../src/game/recovery.js';

test('missing or blank grace uses one second and custom values use milliseconds', () => {
  for (const value of [undefined, '', '   ']) assert.equal(parseFinalMatchGraceMs(value), 1000);
  assert.equal(parseFinalMatchGraceMs(' 2750 '), 2750);
  assert.equal(parseFinalMatchGraceMs('1'), 1);
});

test('invalid grace values identify the setting at startup', () => {
  for (const value of ['0', '-1', '1.5', '2s', '1e3', 'Infinity', '9007199254740992']) {
    assert.throws(() => parseFinalMatchGraceMs(value), /FINAL_MATCH_GRACE_MS/);
  }
});

test('an abort clears the deadline and preserves the configured duration', () => {
  const state = createGameState(parseFinalMatchGraceMs('2750'));
  state.finalMatchGraceDeadline = 9000;
  resetAbortedGame(state);
  assert.equal(state.finalMatchGraceDeadline, null);
  assert.equal(state.finalMatchGraceMs, 2750);
});
