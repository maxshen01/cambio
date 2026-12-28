// Only swaps made after the calling turn exclude the caller's hand.
import assert from 'node:assert/strict';
import test from 'node:test';
import { callCambio } from '../../src/game/turns/actions.js';
import { usePower, choosePowerTargets, finishPowerPeek, choosePowerSwap } from '../../src/game/turns/powers.js';
import { drawnPower, rejectsUnchanged } from '../helpers/activeGame.js';

const slot = (playerId, handSlotId = 1) => ({ playerId, handSlotId });
const caller = slot('p4');

for (const rank of [11, 12, 13]) {
  test(`rank ${rank} rejects either caller position and allows a fresh legal pair`, () => {
    const state = drawnPower(rank, 'p1', 'clubs');
    state.phase = 'finalRound';
    state.cambioCalledBy = 'p4';
    state.players[3].calledCambio = true;
    usePower(state, 'p1');
    if (rank !== 11) {
      const peekTargets = rank === 12 ? [caller] : [caller, slot('p4', 2)];
      const peek = choosePowerTargets(state, 'p1', { peekTargets });
      assert.deepEqual(peek.targets.map(item => item.target), peekTargets);
      finishPowerPeek(state, 'p1');
    }
    const swap = rank === 11 ? choosePowerTargets : choosePowerSwap;
    for (const pair of [{ first: caller, second: slot('p2') }, { first: slot('p3'), second: caller }]) {
      rejectsUnchanged(state, () => swap(state, 'p1', pair), 'SWAP_NOT_ALLOWED');
    }
    const original = state.players[1].hand[0].card;
    swap(state, 'p1', { first: slot('p2'), second: slot('p3') });
    assert.equal(state.players[2].hand[0].card, original);
    assert.equal(state.turn, 'p2');
  });
}

test('declaring after a peek still permits the caller to swap their own card', () => {
  const state = drawnPower(12, 'p1', 'clubs');
  usePower(state, 'p1');
  choosePowerTargets(state, 'p1', { peekTargets: [slot('p2')] });
  finishPowerPeek(state, 'p1');
  callCambio(state, 'p1');
  const original = state.players[0].hand[0].card;
  choosePowerSwap(state, 'p1', { first: slot('p1'), second: slot('p3') });
  assert.equal(state.players[2].hand[0].card, original);
  assert.equal(state.phase, 'finalRound');
});
