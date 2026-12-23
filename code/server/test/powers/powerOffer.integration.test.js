// Offers leave replacement available; activation and skipping need no preceding discard request.
import assert from 'node:assert/strict';
import test from 'node:test';
import { powerRoom } from '../helpers/powerRoom.js';
import { accepted, rejectedCommand, nextEvent } from '../helpers/socket.js';

test('malformed empty-command payloads cannot activate or skip a held power', async t => {
  const room = await powerRoom(t, 7);
  await room.draw();
  const before = structuredClone(room.gameState);
  await rejectedCommand(room.clients[0], 'usePower', null, 'INVALID_GAMEPLAY_PAYLOAD');
  await rejectedCommand(room.clients[0], 'skipPower', { unexpected: true }, 'INVALID_GAMEPLAY_PAYLOAD');
  await room.drain();
  assert.deepEqual(room.gameState, before);
  room.records.forEach(record => assert.deepEqual(record, []));
});

for (const [rank, power] of [[7, 'selfPeek'], [9, 'opponentPeek'], [11, 'blindSwap'], [12, 'onePeekSwap'], [13, 'twoPeekSwap']]) {
  test(`${power}: offers privately on draw and activates directly in public order`, async t => {
    const room = await powerRoom(t, rank);
    const { clients, records, gameState: state } = room;
    const draws = clients.map(client => nextEvent(client, 'cardDrawn'));
    await accepted(clients[0], 'drawCard', { source: 'deck' });
    const views = await Promise.all(draws);
    views.forEach((view, index) => assert.deepEqual(view, index === 0
      ? { playerId: clients[0].id, source: 'deck', faceUp: true, cardId: room.held.cardId, availablePower: power }
      : { playerId: clients[0].id, source: 'deck', faceUp: false, availablePower: null }));
    await room.drain();
    records.forEach((record, index) => assert.deepEqual(record.map(item => item.event),
      index === 4 ? [] : ['cardDrawn']));
    assert.equal(state.turnStep, 'awaitingDrawnCardResolution');
    assert.equal(state.pendingPower, null);
    assert.equal(state.players[0].drawnCardRevealed, false);
    room.clear();
    await room.activate();
    records.forEach((record, index) => assert.deepEqual(record, index === 4 ? [] : [
      { event: 'powerActivated', payload: { playerId: clients[0].id, cardId: room.held.cardId, power } },
    ]));
    assert.equal(state.pendingPower?.stage, 'awaitingTargets');
    const before = structuredClone(state);
    await rejectedCommand(clients[0], 'usePower', {}, 'POWER_NOT_AVAILABLE');
    await room.drain();
    assert.deepEqual(state, before);
  });
}

for (const action of ['skipPower', 'swapDrawnCard']) {
  test(`offered power allows ${action} without activation`, async t => {
    const room = await powerRoom(t, 13);
    const { clients, records, gameState: state, held } = room;
    await room.draw();
    const turns = clients.map(client => nextEvent(client, 'turnChanged'));
    await accepted(clients[0], action, action === 'skipPower' ? {} : { target: { playerId: clients[0].id, handSlotId: 1 } });
    await Promise.all(turns);
    await room.drain();
    records.forEach((record, index) => assert.deepEqual(record.map(item => item.event), index === 4 ? [] :
      [...(action === 'swapDrawnCard' ? ['cardSwapped'] : []), 'discardPileUpdated', 'turnChanged']));
    assert.equal(state.players[0].drawnCard, null);
    assert.equal(state.pendingPower, null);
    if (action === 'swapDrawnCard') assert.equal(state.players[0].hand[0].card, held);
    else assert.equal(state.discardPile.cards.at(-1), held);
  });
}
