import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseReplacement } from '../../src/bots/decisions/replace.js';
import { createMemory } from '../../src/bots/memory.js';

test('hand estimates include unknown occupied slots but exclude gaps and other players', () => {
  const memory = createMemory(() => 0);
  memory.deal([
    { playerId: 'me', handSlotId: 8, faceUp: true, cardId: 2 },
    { playerId: 'me', handSlotId: 3, faceUp: false },
    { playerId: 'other', handSlotId: 3, faceUp: true, cardId: 13 },
  ]);
  const hand = memory.getHand('me');
  assert.deepEqual(hand, [{ handSlotId: 3, cardId: null }, { handSlotId: 8, cardId: 2 }]);
  assert.equal(chooseReplacement(hand, 5), 3);
  assert.equal(chooseReplacement(hand, 6), null);
});

test('replace the highest score even with a powered draw, preserving negative cards', () => {
  const hand = [
    { handSlotId: 2, cardId: 25 }, { handSlotId: 4, cardId: 9 },
    { handSlotId: 5, cardId: 39 }, { handSlotId: 6, cardId: null },
  ];
  assert.equal(chooseReplacement(hand, 7), 4);
  assert.equal(chooseReplacement(hand, 10), null);
  assert.equal(chooseReplacement([{ handSlotId: 3, cardId: 53 }], 38), 3);
  assert.equal(chooseReplacement([], 1), null);
});

test('a discard pickup requires replacement even if the hand has since improved', () => {
  const hand = [{ handSlotId: 2, cardId: 1 }, { handSlotId: 6, cardId: 3 }];
  assert.equal(chooseReplacement(hand, 4, 'deck'), null);
  assert.equal(chooseReplacement(hand, 4, 'discard'), 6);
});
