// Every power leaves a low deck untouched until the held card is discarded.
import assert from 'node:assert/strict';
import test from 'node:test';
import { choosePowerSwap, choosePowerTargets, finishPowerPeek, skipPower, usePower } from '../../src/game/turns/powers.js';
import { allCards, drawnPower } from '../helpers/activeGame.js';

const own = { playerId: 'p1', handSlotId: 2 };
const other = { playerId: 'p2', handSlotId: 1 };
const pair = { first: { playerId: 'p1', handSlotId: 1 }, second: other };

for (const [name, rank, targets, finish] of [
  ['Skip', 7, null, skipPower],
  ['Self peek', 7, { peekTarget: own }, finishPowerPeek],
  ['Opponent peek', 9, { peekTarget: other }, finishPowerPeek],
  ['Jack', 11, null, choosePowerTargets],
  ['Queen', 12, { peekTargets: [own] }, choosePowerSwap],
  ['King', 13, { peekTargets: [own, other] }, choosePowerSwap],
]) {
  test(name + ' refills only on completion and conserves all physical cards', () => {
    const state = drawnPower(rank, 'p1', 'clubs');
    const original = new Set(allCards(state));
    assert.equal(original.size, 108);
    const held = state.players[0].drawnCard;
    const deck = state.deck.cards;
    const discards = state.discardPile.cards;
    discards.unshift(...deck.splice(0, deck.length - 2));
    const remaining = [...deck];
    const before = [...discards];

    if (finish !== skipPower) usePower(state, 'p1');
    if (targets) choosePowerTargets(state, 'p1', targets);
    if (finish === choosePowerSwap) finishPowerPeek(state, 'p1');
    assert.deepEqual(state.deck.cards, remaining);
    assert.deepEqual(state.discardPile.cards, before);

    if (finish === skipPower || finish === finishPowerPeek) finish(state, 'p1', () => 0);
    else finish(state, 'p1', pair, () => 0);
    assert.deepEqual(state.deck.cards.slice(-2), remaining);
    assert.deepEqual(state.discardPile.cards, [before.at(-1), held]);
    assert.equal(state.discardPile.topMatchStatus, 'eligible');
    const after = allCards(state);
    assert.equal(after.length, original.size);
    assert.ok(after.every(card => original.delete(card)), 'Each physical card must occur exactly once');
  });
}
