import assert from 'node:assert/strict';
import test from 'node:test';
import { timedFinalRoom, matchTarget, sendMatchAction, expectMatchError, expectPublic } from '../helpers/matchRoom.js';
import { join } from '../helpers/room.js';
import { accepted, rejectedCommand, nextEvent, recordEvents } from '../helpers/socket.js';

test('idle expiry publishes the same complete result once to the four participants only', async t => {
  const room = await timedFinalRoom(t);
  const { gameState: state, timers, clients } = room;
  const ids = clients.map(client => client.id);
  const players = state.players.map(({ id, displayName, seatId, hand }) => ({
    summary: { playerId: id, displayName, seatId, connected: true, isReady: false },
    hand: hand.map(({ handSlotId, card }) => ({ playerId: id, handSlotId, faceUp: true, cardId: card.cardId })),
  }));
  const winners = [ids[3]];
  const scores = [30, 32, 21, 7].map((score, index) => ({ playerId: ids[index], score, cardCount: 4 }));
  state.players.reverse();
  room.setElapsed(2749);
  timers[0].callback();
  await room.drain();
  expectPublic(room, []);
  assert.equal(state.completedResult, null);
  assert.equal(timers[1].delay, 1);
  room.setElapsed(2750);
  timers[1].callback();
  timers[1].callback();
  await room.drain();
  const result = {
    phase: 'roundOver', players, winners, scores, cambioCalledBy: ids[1],
    discardTop: { cardId: 5 }, drawnCard: null, drawnFrom: null,
    turnPlayerId: null, turnStep: null, powerPrompt: null, matchStage: null,
    giftPrompt: null, matchingAllowed: false, finalMatchGraceActive: false,
  };
  expectPublic(room, [{ event: 'roundOver', payload: result }, { event: 'gameOver', payload: { winners } }]);
  assert.deepEqual(state.completedResult, result);
  assert.deepEqual(state.players.map(player => player.score), [7, 21, 32, 30]);
  assert.deepEqual(state.winners, winners);
  assert.equal(state.phase, 'roundOver');
  assert.equal(state.finalMatchGraceDeadline, null);
  assert.ok(state.players.every(player => !player.isReady && !player.drawnCard && !player.drawnCardRevealed));
  await expectMatchError(room, 0, 'attemptMatch', matchTarget(room, 0), 'MATCH_NOT_AVAILABLE');
  await expectMatchError(room, 0, 'chooseCardToGive', matchTarget(room, 0), 'GIFT_NOT_AVAILABLE');
  await expectMatchError(room, 0, 'drawCard', { source: 'deck' }, 'NOT_YOUR_TURN');
  await sendMatchAction(room, 0, 'ready', {});
  assert.equal(state.players.find(player => player.id === ids[0]).isReady, true);
  state.players[0].displayName = 'Changed';
  state.players[0].isReady = true;
  state.players[0].hand.pop();
  state.winners.length = 0;
  assert.deepEqual(state.completedResult, result);
  assert.throws(() => { state.completedResult.players[0].hand[0].cardId = 99; }, TypeError);
  assert.throws(() => state.completedResult.winners.pop(), TypeError);
});

for (const timing of ['before expiry', 'after timer', 'before delayed timer']) {
  test(`gift settles ${timing}: score the gift and penalty exactly once`, async t => {
    const room = await timedFinalRoom(t);
    const { gameState: state, timers } = room;
    await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 3));
    room.clear();
    if (timing !== 'before expiry') room.setElapsed(2751);
    if (timing === 'after timer') {
      timers[0].callback();
      await room.drain();
      expectPublic(room, []);
      assert.equal(state.phase, 'finalRound');
    }
    await sendMatchAction(room, 1, 'chooseCardToGive', matchTarget(room, 1));
    if (timing === 'before expiry') {
      assert.equal(state.completedResult, null);
      room.setElapsed(2750);
    }
    timers[0].callback();
    await room.drain();
    for (const record of room.records.slice(0, 4)) {
      assert.deepEqual(record.map(item => item.event), ['cardGiven', 'penaltyCardDrawn', 'roundOver', 'gameOver']);
      const result = record[2].payload;
      // Seat 2 gives the five of diamonds. Seat 4 also draws the queen of hearts.
      assert.deepEqual(result.scores.map(entry => entry.score), [30, 27, 21, 5]);
      assert.deepEqual(result.players[1].hand.map(card => card.handSlotId), [2, 3, 4]);
      assert.deepEqual(result.players[3].hand.slice(-2).map(card => card.cardId), [18, 38]);
    }
    assert.deepEqual(room.records[4], []);
    assert.equal(state.matchAttemptedBy.size, 0);
    assert.equal(state.pendingMatch, null);
  });
}

for (const cause of ['disconnect', 'missing penalty', 'scoring failure']) {
  test(`${cause} aborts without results and invalidates old callbacks`, async t => {
    const room = await timedFinalRoom(t);
    const { gameState: state, timers, clients } = room;
    const logs = t.mock.method(console, 'error', () => {});
    const aborted = nextEvent(clients[0], 'gameAborted');
    if (cause === 'disconnect') {
      await room.disconnect(clients[3]);
    } else if (cause === 'missing penalty') {
      state.deck.cards = [];
      clients[2].emit('attemptMatch', matchTarget(room, 2), () => assert.fail('Unexpected acknowledgement'));
    } else {
      Object.defineProperty(state.players[2].hand[0].card, 'rank', {
        get() { throw new Error('Injected scoring failure'); },
      });
      room.setElapsed(2750);
      timers[0].callback();
    }
    assert.equal((await aborted).reason, cause === 'disconnect' ? 'PLAYER_DISCONNECTED' : 'SERVER_ERROR');
    await room.drain();
    assert.equal(logs.mock.callCount(), cause === 'disconnect' ? 0 : 1);
    assert.equal(state.phase, 'waitingForPlayers');
    assert.equal(state.completedResult, null);
    if (cause !== 'scoring failure') assert.equal(timers[0].cancelled, true);
    assert.ok(room.records.flat().every(({ event }) => !['roundOver', 'gameOver'].includes(event)));
    assert.deepEqual(room.records[4], []);
    room.clear();
    // Simulate a subsequent round with the same numeric deadline.
    Object.assign(state, { phase: 'finalRound', finalMatchGraceDeadline: 7750 });
    room.setElapsed(3000);
    timers[0].callback();
    await room.drain();
    expectPublic(room, []);
    assert.equal(state.phase, 'finalRound');
  });
}

test('a ready player leaving after scoring keeps their final hand but loses their mark', async t => {
  const room = await timedFinalRoom(t);
  room.setElapsed(2750);
  room.timers[0].callback();
  await room.drain();
  const { clients, gameState } = room;
  const result = gameState.completedResult;
  await sendMatchAction(room, 0, 'ready', {});
  const departure = nextEvent(clients[1], 'playerDisconnected');
  await room.disconnect(clients[0]);
  const { players } = await departure;
  assert.deepEqual(players.map(player => player.playerId), clients.slice(1).map(client => client.id));
  for (const index of [1, 2, 3]) await sendMatchAction(room, index, 'ready', {});
  assert.equal(gameState.phase, 'roundOver');
  assert.equal(gameState.completedResult, result);
});

test('a replacement gets only current seats and readiness when the winner leaves', async t => {
  const room = await timedFinalRoom(t);
  room.setElapsed(2750);
  room.timers[0].callback();
  await room.drain();
  const { clients, gameState, observer } = room;
  const result = structuredClone(gameState.completedResult);
  assert.deepEqual(result.winners, [clients[3].id]);
  await sendMatchAction(room, 0, 'ready', {});
  await sendMatchAction(room, 3, 'ready', {});
  await room.disconnect(clients[3]);
  const { records } = recordEvents(t, [observer]);
  const { ack, view } = await join(observer, 'Taylor', clients.slice(0, 3));
  await room.drain();
  assert.deepEqual(ack, { ok: true, playerId: observer.id, seatId: 4 });
  assert.deepEqual(view, { players: [...clients.slice(0, 3), observer].map((client, index) => ({
    playerId: client.id, seatId: index + 1, displayName: index === 3 ? 'Taylor' : 'Player ' + (index + 1),
    connected: true, isReady: index === 0,
  })) });
  assert.deepEqual(records[0], [{ event: 'playerJoined', payload: view }]);
  const replacement = gameState.players.find(player => player.id === observer.id);
  assert.equal(replacement.score, 0);
  assert.deepEqual(replacement.hand, []);
  assert.deepEqual(gameState.completedResult, result);
});

test('the last departure clears results and allows a fresh group to join', async t => {
  const room = await timedFinalRoom(t);
  room.setElapsed(2750);
  room.timers[0].callback();
  await room.drain();
  assert.ok(room.gameState.completedResult);
  for (const client of room.clients) await room.disconnect(client);
  assert.equal(room.gameState.phase, 'waitingForPlayers');
  assert.equal(room.gameState.completedResult, null);
  assert.deepEqual(room.gameState.winners, []);
  assert.equal(room.gameState.players.length, 0);
  assert.equal(room.gameState.finalMatchGraceMs, 2750);
  for (let seat = 1; seat <= 4; seat++) {
    const { ack } = await join(await room.connect(), 'Player ' + seat);
    assert.equal(ack.seatId, seat);
  }
});

test('a repeated rematch request cannot confirm opening cards or restart a finished timer', async t => {
  const room = await timedFinalRoom(t);
  const { clients, gameState, timers } = room;
  room.setElapsed(2750);
  timers[0].callback();
  await room.drain();
  room.clear();
  for (const client of clients) await accepted(client, 'ready', {});
  await room.drain();
  assert.equal(gameState.phase, 'memorization');
  await rejectedCommand(clients[3], 'ready', {}, 'READY_NOT_AVAILABLE');
  timers[0].callback();
  await room.drain();
  for (const [index, record] of room.records.slice(0, 4).entries()) {
    assert.deepEqual(record.map(item => item.event), [...Array(4).fill('playerReady'), 'dealComplete']);
    const deal = record.at(-1).payload;
    assert.equal(deal.cards.length, 16);
    assert.deepEqual(deal.cards.filter(card => 'cardId' in card).map(card => [card.playerId, card.handSlotId]),
      [[clients[index].id, 2], [clients[index].id, 4]]);
  }
  assert.deepEqual(room.records[4], []);
  const { dealId } = room.records[0].at(-1).payload;
  for (const client of clients.slice(0, 3)) await accepted(client, 'ready', { dealId });
  assert.equal(gameState.turn, null);
  await accepted(clients[3], 'ready', { dealId });
  assert.equal(gameState.phase, 'active');
});
