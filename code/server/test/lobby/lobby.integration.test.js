// Checks lobby membership and readiness through real sockets.
import assert from 'node:assert/strict';
import test from 'node:test';
import { accepted, rejectedCommand, recordEvents, nextEvent } from '../helpers/socket.js';
import { harness, join } from '../helpers/room.js';

test('setup commands require callbacks and empty readiness payloads', async t => {
  const { connect, gameState, drain } = await harness(t);
  const client = await connect();
  const { records, clear } = recordEvents(t, [client]);
  client.emit('joinRoom', { displayName: 'One' });
  client.emit('joinRoom', { displayName: 'One' }, 'invalid');
  await drain(client);
  assert.deepEqual(gameState.players, []);
  assert.deepEqual(records, [[]]);

  await join(client, 'One');
  clear();
  for (const event of ['ready', 'unready']) {
    const before = structuredClone(gameState);
    client.emit(event, {});
    client.emit(event, {}, 'invalid');
    await rejectedCommand(client, event, null, 'INVALID_GAMEPLAY_PAYLOAD');
    await rejectedCommand(client, event, { unexpected: true }, 'INVALID_GAMEPLAY_PAYLOAD');
    await drain(client);
    assert.deepEqual(gameState, before);
    assert.deepEqual(records, [[]]);
    const sequence = [];
    const notice = event === 'ready' ? 'playerReady' : 'playerUnready';
    client.once(notice, () => sequence.push(notice));
    client.emit(event, {}, result => sequence.push(result));
    await drain(client);
    assert.deepEqual(sequence, [notice, { ok: true }]);
    clear();
  }
});

test('two contenders for the last seat produce one success and one ROOM_FULL', async t => {
  const { connect, gameState, drain, disconnect } = await harness(t);
  const seated = [];
  for (let seat = 1; seat <= 3; seat++) {
    const client = await connect();
    await join(client, `Player ${seat}`, seated);
    seated.push(client);
  }
  const contenders = await Promise.all([connect(), connect()]);
  const result = await Promise.all(contenders.map((client, index) =>
    client.timeout(1500).emitWithAck('joinRoom', { displayName: 'Contender ' + index })));
  assert.equal(result.filter(outcome => outcome.ok && outcome.seatId === 4).length, 1);
  assert.equal(result.filter(outcome => !outcome.ok && outcome.error.code === 'ROOM_FULL').length, 1);
  assert.equal(gameState.players.length, 4);
  assert.equal(new Set(gameState.players.map(player => player.seatId)).size, 4);
  assert.ok(contenders.every(client => client.connected));
});

test('each join broadcasts a complete public lobby before acknowledging identity', async t => {
  const { connect, gameState, drain, disconnect } = await harness(t);
  const clients = [];
  let dealEvents = 0;
  for (let i = 1; i <= 4; i++) {
    const client = await connect();
    client.on('dealComplete', () => {
      dealEvents++;
    });

    const { ack, view } = await join(client, ` Player ${i} `, clients);
    clients.push(client);
    assert.deepEqual(ack, { ok: true, playerId: client.id, seatId: i });

    const expectedPlayers = clients.map((socket, index) => {
      return {
        playerId: socket.id,
        displayName: `Player ${index + 1}`,
        seatId: index + 1,
        connected: true,
        isReady: false,
      };
    });
    assert.deepEqual(view, { players: expectedPlayers });
    assert.equal(JSON.stringify(view).includes('drawnCard'), false);
    assert.equal(JSON.stringify(view).includes('hand'), false);
  }

  assert.equal(gameState.players.length, 4);
  await drain();
  assert.equal(dealEvents, 0);
});

test('invalid, repeated, and full joins only send requester errors', async t => {
  const { connect, gameState, drain, disconnect } = await harness(t);
  const clients = [];
  const first = await connect();
  await join(first, 'One');
  clients.push(first);
  const outsider = await connect();

  async function rejectJoin(requester, payload, code) {
    const before = structuredClone(gameState);
    const { records } = recordEvents(t, [...clients, outsider]);
    await rejectedCommand(requester, 'joinRoom', payload, code);
    await drain(requester);
    records.forEach(record => assert.deepEqual(record, []));
    assert.deepEqual(gameState, before);
  }

  await rejectJoin(outsider, {}, 'INVALID_NAME');
  await rejectJoin(first, { displayName: 'Again' }, 'ALREADY_IN_ROOM');
  for (let i = 2; i <= 4; i++) {
    const client = await connect();
    await join(client, `${i}`, clients);
    clients.push(client);
  }
  await rejectJoin(outsider, { displayName: 'Five' }, 'ROOM_FULL');


});

test('disconnect broadcasts a public view only for seated departures and reuses the gap', async t => {
  const { connect, gameState, drain, disconnect } = await harness(t);
  const first = await connect();
  const middle = await connect();
  const last = await connect();
  const outsider = await connect();
  await join(first, 'One');
  await join(middle, 'Two', [first]);
  await join(last, 'Three', [first, middle]);
  gameState.players[0].isReady = true;
  gameState.players[2].isReady = true;

  let unexpected = 0;
  outsider.on('playerDisconnected', () => { unexpected++; });
  first.on('playerJoined', () => { unexpected++; });
  const firstUpdate = nextEvent(first, 'playerDisconnected');
  const lastUpdate = nextEvent(last, 'playerDisconnected');
  await disconnect(middle);
  const [firstView, lastView] = await Promise.all([firstUpdate, lastUpdate]);
  assert.deepEqual(firstView, lastView);
  assert.deepEqual(firstView, { players: [
    { playerId: first.id, displayName: 'One', seatId: 1, connected: true, isReady: true },
    { playerId: last.id, displayName: 'Three', seatId: 3, connected: true, isReady: true },
  ] });
  assert.deepEqual(gameState.players.map(player => player.seatId), [1, 3]);

  let extraDisconnects = 0;
  first.on('playerDisconnected', () => { extraDisconnects++; });
  last.on('playerDisconnected', () => { extraDisconnects++; });
  await disconnect(outsider);
  assert.equal(unexpected, 0);
  assert.equal(extraDisconnects, 0);
  assert.deepEqual(gameState.players.map(player => player.seatId), [1, 3]);

  const replacement = await connect();
  const { ack, view } = await join(replacement, 'Replacement', [first, last]);
  assert.equal(ack.seatId, 2);
  assert.deepEqual(view.players.map(player => [player.seatId, player.isReady]), [
    [1, true], [2, false], [3, true],
  ]);
  assert.equal(JSON.stringify(firstView).includes('hand'), false);
  assert.equal(JSON.stringify(firstView).includes('drawnCard'), false);
});

test('ready rejects unseated senders and incomplete hands only at the requesting socket', async t => {
  const { connect, gameState, drain, disconnect } = await harness(t);
  const seated = await connect();
  const outsider = await connect();
  await join(seated, 'One');
  const { records } = recordEvents(t, [seated, outsider]);
  await rejectedCommand(outsider, 'ready', {}, 'NOT_IN_ROOM');
  gameState.players[0].hand.push({ handSlotId: 1 });
  const before = structuredClone(gameState);
  await rejectedCommand(seated, 'ready', {}, 'READY_NOT_AVAILABLE');
  await drain(seated);
  assert.deepEqual(records, [[], []]);
  assert.deepEqual(gameState, before);
});

test('unready reaches seated clients and remains available after an undealt departure', async t => {
  const { connect, gameState, drain, disconnect } = await harness(t);
  const outsider = await connect();
  const clients = [];
  let outsiderUpdates = 0;
  let extraUpdates = 0;
  outsider.on('playerUnready', () => { outsiderUpdates++; });
  for (let seat = 1; seat <= 4; seat++) {
    const client = await connect();
    client.on('playerUnready', () => { extraUpdates++; });
    await join(client, `Player ${seat}`, clients);
    clients.push(client);
  }
  await rejectedCommand(outsider, 'unready', {}, 'NOT_IN_ROOM');

  const initialReady = nextEvent(clients[0], 'playerReady');
  await accepted(clients[0], 'ready', {});
  await initialReady;
  assert.equal(gameState.players[0].isReady, true);
  const updates = clients.map(client => nextEvent(client, 'playerUnready'));
  await accepted(clients[0], 'unready', {});
  assert.deepEqual(await Promise.all(updates), clients.map(() => ({ playerId: clients[0].id })));
  assert.equal(gameState.players[0].isReady, false);
  const broadcastCount = extraUpdates;
  await accepted(clients[0], 'unready', {});
  await drain(clients[0]);
  assert.equal(extraUpdates, broadcastCount);
  assert.equal(outsiderUpdates, 0);

  for (const client of clients.slice(0, 3)) {
    const event = nextEvent(clients[0], 'playerReady');
    await accepted(client, 'ready', {});
    assert.deepEqual(await event, { playerId: client.id });
  }
  const departure = nextEvent(clients[0], 'playerDisconnected');
  await disconnect(clients[1]);
  await departure;
  const unlocked = nextEvent(clients[2], 'playerUnready');
  await accepted(clients[0], 'unready', {});
  assert.deepEqual(await unlocked, { playerId: clients[0].id });
  assert.equal(gameState.players.find(player => player.id === clients[0].id).isReady, false);
});

test('normalized duplicate names are private and a departed name can be reused', async t => {
  const { connect, gameState, drain, disconnect } = await harness(t);
  const first = await connect();
  const outsider = await connect();
  await join(first, '  Éva   Smith ');

  let lobbyUpdates = 0;
  let otherErrors = 0;
  first.on('playerJoined', () => { lobbyUpdates++; });
  first.on('error', () => { otherErrors++; });
  for (const displayName of ['e\u0301VA Smith', 'Alice😀']) {
    const before = structuredClone(gameState);
    const result = await outsider.timeout(1500).emitWithAck('joinRoom', { displayName });
    assert.equal(result.ok, false);
    assert.deepEqual(result.error, {
      code: 'INVALID_NAME',
      message: displayName === 'Alice😀'
        ? 'Use letters, numbers, spaces, apostrophes, hyphens, or periods.'
        : 'That name is already taken.',
    });
    await drain(outsider);
    assert.equal(lobbyUpdates, 0);
    assert.equal(otherErrors, 0);
    assert.deepEqual(gameState, before);
  }

  const { ack } = await join(outsider, 'Bob', [first]);
  assert.equal(ack.seatId, 2);
  const departed = nextEvent(outsider, 'playerDisconnected');
  await disconnect(first);
  await departed;
  const replacement = await connect();
  const { ack: replacementAck, view } = await join(replacement, 'éva smith', [outsider]);
  assert.equal(replacementAck.seatId, 1);
  assert.deepEqual(view.players.map(player => player.displayName), ['éva smith', 'Bob']);
});
