// Real socket visibility and settlement with a controlled final matching deadline.
import assert from 'node:assert/strict';
import test from 'node:test';
import { graceRoom, matchTarget, sendMatchAction, expectMatchError } from '../helpers/matchRoom.js';

test('players can match through 999 ms, then only the outstanding gift can settle', async t => {
  const room = await graceRoom(t);
  const state = room.gameState;
  await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 3));
  assert.equal(state.pendingMatch.matcherPlayerId, room.clients[1].id);
  await expectMatchError(room, 1, 'attemptMatch', matchTarget(room, 0), 'MATCH_NOT_AVAILABLE');

  room.setElapsed(999);
  await sendMatchAction(room, 2, 'attemptMatch', matchTarget(room, 2));
  assert.equal(state.players[2].hand.length, 5);
  for (const record of room.records.slice(0, 4)) {
    assert.deepEqual(record.map(item => item.event), ['flipCard', 'matchResult', 'penaltyCardDrawn']);
    assert.equal(record[1].payload.outcome, 'wrong');
  }
  assert.deepEqual(room.records[4], []);

  await expectMatchError(room, 2, 'attemptMatch', matchTarget(room, 2), 'MATCH_NOT_AVAILABLE');
  assert.equal(state.players[2].hand.length, 5);
  room.setElapsed(1000);
  await expectMatchError(room, 0, 'attemptMatch', matchTarget(room, 0), 'MATCH_NOT_AVAILABLE');
  room.setElapsed(1001);
  await sendMatchAction(room, 1, 'chooseCardToGive', matchTarget(room, 1));
  for (const record of room.records.slice(0, 4)) {
    assert.deepEqual(record.map(item => item.event), ['cardGiven', 'penaltyCardDrawn', 'roundOver', 'gameOver']);
    for (const { payload } of record.slice(0, 2)) {
      assert.equal(payload.card.faceUp, false);
      assert.ok(!('cardId' in payload.card));
    }
  }
  assert.deepEqual(room.records[4], []);
  assert.equal(state.pendingMatch, null);
  assert.equal(state.players[3].hand.length, 5);
  assert.equal(state.finalMatchGraceDeadline, null);
  assert.equal(state.phase, 'roundOver');
  assert.deepEqual(state.completedResult.scores.map(score => score.cardCount), [4, 3, 5, 5]);
  // The wrong matcher draws Q♥ (−2), then the gift recipient draws J♥ (+11).
  assert.deepEqual(state.completedResult.scores.map(score => score.score), [30, 27, 19, 18]);
  await expectMatchError(room, 0, 'attemptMatch', matchTarget(room, 0), 'MATCH_NOT_AVAILABLE');
  await expectMatchError(room, 1, 'drawCard', { source: 'deck' }, 'NOT_YOUR_TURN');
});
