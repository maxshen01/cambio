// Direct socket requests cannot bypass caller protection or publish a rejected swap.
import assert from 'node:assert/strict';
import test from 'node:test';
import { powerRoom } from '../helpers/powerRoom.js';
import { accepted, rejectedCommand } from '../helpers/socket.js';

for (const rank of [11, 12]) {
  test(`rank ${rank} privately rejects a swap with the caller and preserves the power`, async t => {
    const room = await powerRoom(t, rank);
    const { gameState: state, clients, records } = room;
    const caller = { playerId: clients[3].id, handSlotId: 1 };
    state.phase = 'finalRound';
    state.cambioCalledBy = caller.playerId;
    state.players[3].calledCambio = true;
    await room.draw();
    await room.activate();
    if (rank === 12) {
      await accepted(clients[0], 'choosePowerTargets', { peekTargets: [caller] });
      await accepted(clients[0], 'finishPowerPeek', {}, 'awaitingSwap');
      await room.drain();
    }
    room.clear();
    const before = structuredClone(state);
    const pair = { first: { playerId: clients[1].id, handSlotId: 1 }, second: caller };
    await rejectedCommand(clients[0], rank === 11 ? 'choosePowerTargets' : 'choosePowerSwap', pair, 'SWAP_NOT_ALLOWED');
    await room.drain();
    assert.deepEqual(state, before);
    records.forEach(record => assert.deepEqual(record, []));
  });
}
