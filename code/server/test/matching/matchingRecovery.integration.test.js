// Matching recovery uses real departures and the shared boundary, with no partial additions.
import assert from 'node:assert/strict';
import test from 'node:test';
import { graceRoom, matchRoom, matchTarget, putMatchCard, resizeMatchHand, sendMatchAction } from '../helpers/matchRoom.js';
import { nextEvent } from '../helpers/socket.js';
import { join, confirmReady } from '../helpers/room.js';
import { createGameState } from '../../src/game/state.js';

function assertReset(room, count) {
  const state = room.gameState;
  assert.deepEqual({ ...state, players: [] }, createGameState());
  assert.equal(state.players.length, count);
  for (const player of state.players) {
    assert.deepEqual(player.hand, []);
    assert.equal(player.isReady, false);
    assert.equal(player.drawnCard, null);
    assert.equal(player.drawnFrom, null);
    assert.equal(player.connected, true);
  }
  assert.deepEqual(room.records[4], []);
}

for (const [gift, setup] of [[false, matchRoom], [true, matchRoom], [false, graceRoom], [true, graceRoom]]) {
  test(`${setup.name}: ${gift ? 'gift recipient' : 'wrong matcher'} overflow disconnects only the affected player and aborts once`, async t => {
    const room = await setup(t);
    const state = room.gameState;
    const affected = gift ? 3 : 0;
    const affectedId = room.clients[affected].id;
    resizeMatchHand(state, affected, 8);
    putMatchCard(state, affected, 1, gift ? 5 : 6);
    if (gift) await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 3));
    if (gift && setup === graceRoom) room.setElapsed(1001);
    room.clear();
    const giverHand = state.players[1].hand;
    const recipientHand = state.players[affected].hand;
    const expectedCount = recipientHand.length;
    const deck = state.deck.cards;
    const deckCount = deck.length;
    const survivors = room.clients.filter((_, index) => index !== affected);
    const aborts = survivors.map(client => nextEvent(client, 'gameAborted'));
    const lost = nextEvent(room.clients[affected], 'disconnect');
    room.clients[gift ? 1 : 0].emit(gift ? 'chooseCardToGive' : 'attemptMatch', matchTarget(room, gift ? 1 : 0), () => assert.fail('Aborted command received an acknowledgement'));
    const notices = await Promise.all(aborts);
    await lost;
    await room.drain();
    for (const notice of notices) {
      assert.equal(notice.reason, 'PLAYER_DISCONNECTED');
      assert.equal(notice.playerId, affectedId);
      assert.deepEqual(notice.lobby.players.map(player => player.seatId), [1, 2, 3, 4].filter(seat => seat !== affected + 1));
    }
    room.records.forEach((record, index) => {
      if (index === affected || index === 4) return;
      assert.deepEqual(record.map(item => item.event), [
        ...(!gift ? ['flipCard', 'matchResult'] : []), 'playerDisconnected', 'gameAborted',
      ]);
      const departure = record.find(item => item.event === 'playerDisconnected').payload;
      assert.equal(departure.players.find(player => player.playerId === affectedId).connected, false);
    });
    assert.equal(giverHand.length, 4);
    assert.equal(recipientHand.length, expectedCount);
    assert.equal(deck.length, deckCount);
    assert.ok(survivors.every(client => client.connected));
    assert.equal(room.clients[affected].connected, false);
    assertReset(room, 3);
  });
}

for (const [kind, setup] of [['wrong', matchRoom], ['emptyMatcher', matchRoom], ['gift', matchRoom], ['gift', graceRoom]]) {
  test(`${setup.name}: unavailable ${kind} mandatory penalty aborts with SERVER_ERROR and no partial additions`, async t => {
    const room = await setup(t);
    const state = room.gameState;
    if (kind === 'emptyMatcher') resizeMatchHand(state, 1, 0);
    if (kind === 'gift') await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 3));
    if (setup === graceRoom) room.setElapsed(1001);
    state.deck.cards = [];
    room.clear();
    const originalHands = state.players.map(player => player.hand);
    const counts = originalHands.map(hand => hand.length);
    const logs = t.mock.method(console, 'error', () => {});
    const aborts = room.clients.map(client => nextEvent(client, 'gameAborted'));
    const matcher = kind === 'wrong' ? 0 : 1;
    room.clients[matcher].emit(kind === 'gift' ? 'chooseCardToGive' : 'attemptMatch',
      matchTarget(room, kind === 'gift' ? 1 : kind === 'wrong' ? 2 : 3), () => assert.fail('Aborted command received an acknowledgement'));
    for (const notice of await Promise.all(aborts)) {
      assert.equal(notice.reason, 'SERVER_ERROR');
      assert.equal('playerId' in notice, false);
    }
    await room.drain();
    room.records.forEach((record, index) => assert.deepEqual(record.map(item => item.event), index === 4 ? [] : [
      ...(kind === 'gift' ? [] : ['flipCard', 'matchResult']), 'gameAborted',
    ]));
    originalHands.forEach((hand, index) => assert.equal(hand.length, counts[index] - Number(kind === 'emptyMatcher' && index === 3)));
    assert.equal(logs.mock.callCount(), 1);
    assert.ok(room.clients.every(client => client.connected));
    assertReset(room, 4);
  });
}

for (const [departing, setup] of [[1, matchRoom], [3, matchRoom], [1, graceRoom]]) {
  test(`${setup.name}: disconnecting the gift ${departing === 1 ? 'matcher' : 'recipient'} clears settlement and allows replacement/redeal`, async t => {
    const room = await setup(t);
    await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 3));
    room.clear();
    const departedId = room.clients[departing].id;
    const survivors = room.clients.filter((_, index) => index !== departing);
    const aborts = survivors.map(client => nextEvent(client, 'gameAborted'));
    await room.disconnect(room.clients[departing]);
    for (const notice of await Promise.all(aborts)) {
      assert.equal(notice.reason, 'PLAYER_DISCONNECTED');
      assert.equal(notice.playerId, departedId);
    }
    room.records.forEach((record, index) => {
      if (index !== departing && index !== 4) assert.deepEqual(record.map(item => item.event), ['playerDisconnected', 'gameAborted']);
    });
    assertReset(room, 3);
    const replacement = await room.connect();
    assert.equal((await join(replacement, 'Replacement', survivors)).ack.seatId, departing + 1);
    const seated = [...survivors, replacement];
    for (const client of seated.slice(0, 3)) await confirmReady(client, seated);
    const deals = seated.map(client => nextEvent(client, 'dealComplete'));
    await confirmReady(seated[3], seated);
    await Promise.all(deals);
    assert.ok(room.gameState.players.every(player => player.hand.length === 4));
    assert.equal(room.gameState.pendingMatch, null);
    assert.equal(room.gameState.finalMatchGraceDeadline, null);
  });
}

for (const event of ['attemptMatch', 'chooseCardToGive']) {
  test(`${event} fault after mutation aborts without publishing a partial effect`, async t => {
    const room = await matchRoom(t);
    const state = room.gameState;
    if (event === 'chooseCardToGive') {
      await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 3));
      state.players[3].hand.push = function (slot) {
        Array.prototype.push.call(this, slot);
        throw new Error('injected addition fault');
      };
    } else {
      state.matchAttemptedBy.add = function (id) {
        Set.prototype.add.call(this, id);
        throw new Error('injected match consumption fault');
      };
    }
    room.clear();
    const logs = t.mock.method(console, 'error', () => {});
    const aborts = room.clients.map(client => nextEvent(client, 'gameAborted'));
    room.clients[1].emit(event, matchTarget(room, event === 'attemptMatch' ? 3 : 1), () => assert.fail('Aborted command received an acknowledgement'));
    for (const notice of await Promise.all(aborts)) assert.equal(notice.reason, 'SERVER_ERROR');
    await room.drain();
    room.records.forEach((record, index) => assert.deepEqual(record.map(item => item.event), index === 4 ? [] : ['gameAborted']));
    assert.equal(logs.mock.callCount(), 1);
    assertReset(room, 4);
    await confirmReady(room.clients[0], room.clients);
    assert.equal(state.players[0].isReady, true);
  });
}
