import assert from 'node:assert/strict';
import test from 'node:test';
import { turnRoom } from '../helpers/botRoom.js';
import { accepted, nextEvent } from '../helpers/socket.js';

function advance(pending) {
  assert.equal(pending.size, 1, 'only the current player should be thinking');
  const [[run, delay]] = pending;
  assert.ok(delay >= 1500 && delay <= 3000);
  pending.delete(run);
  run();
}

test('two bots take consecutive turns, replacing from discard then skipping an unwanted power', async t => {
  const { bots: [first, second], guest, pending } = await turnRoom(t, [4, 10]);
  const pickup = nextEvent(first.socket, 'cardDrawn');
  advance(pending);
  assert.equal((await pickup).source, 'discard');
  const swap = nextEvent(first.socket, 'cardSwapped');
  const next = nextEvent(second.socket, 'turnChanged');
  advance(pending);
  assert.deepEqual((await swap).target, { playerId: first.socket.id, handSlotId: 2 });
  assert.equal((await next).playerId, second.socket.id);
  const draw = nextEvent(second.socket, 'cardDrawn');
  advance(pending);
  assert.equal((await draw).source, 'deck');
  const end = nextEvent(second.socket, 'turnChanged');
  advance(pending);
  assert.equal((await end).playerId, guest.id);
  assert.equal(second.memory.discardTopId, 10);
  assert.equal(pending.size, 0);
});

test('an improving powered deck draw replaces the highest card instead of using the power', async t => {
  const { bots: [first], pending } = await turnRoom(t, [5, 7]);
  const draw = nextEvent(first.socket, 'cardDrawn');
  advance(pending);
  assert.equal((await draw).cardId, 7);
  const swap = nextEvent(first.socket, 'cardSwapped');
  advance(pending);
  assert.deepEqual((await swap).target, { playerId: first.socket.id, handSlotId: 2 });
});

test('a gift interrupts a pending replacement and the bot reassesses the changed hand', async t => {
  const { bots: [first, second], pending, human, guest } = await turnRoom(t, [22, 6]);
  const draw = nextEvent(first.socket, 'cardDrawn');
  advance(pending);
  await draw;
  const target = { playerId: first.socket.id, handSlotId: 2 };
  const result = nextEvent(first.socket, 'matchResult');
  await accepted(human, 'attemptMatch', { target });
  assert.equal((await result).giftRequired, true);
  assert.equal(pending.size, 0);
  const penalty = nextEvent(first.socket, 'penaltyCardDrawn');
  await accepted(guest, 'attemptMatch', { target: { playerId: second.socket.id, handSlotId: 2 } });
  await penalty;
  assert.equal(pending.size, 0);
  const settled = nextEvent(first.socket, 'penaltyCardDrawn');
  await accepted(human, 'chooseCardToGive', { target: { playerId: human.id, handSlotId: 1 } });
  await settled;
  const end = nextEvent(first.socket, 'turnChanged');
  advance(pending);
  assert.equal((await end).playerId, second.socket.id);
  assert.equal(first.memory.discardTopId, 6);
});

test('an abort cancels the delayed draw', async t => {
  const { bots: [first], pending, disconnect, guest } = await turnRoom(t, [5]);
  assert.equal(pending.size, 1);
  const abort = nextEvent(first.socket, 'gameAborted');
  await disconnect(guest);
  await abort;
  assert.equal(pending.size, 0);
});
