import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseDraw } from '../../src/bots/decisions/draw.js';

test('take an improving discard up to and including four points', () => {
  const hand = [{ handSlotId: 3, cardId: 10 }];
  assert.equal(chooseDraw(hand, null), 'deck');
  assert.equal(chooseDraw(hand, 4), 'discard');
  assert.equal(chooseDraw(hand, 5), 'deck');
  assert.equal(chooseDraw(hand, 38), 'discard'); // Queen of hearts
});

test('a cheap discard must still improve the hand, including an empty one', () => {
  const hand = [{ handSlotId: 1, cardId: 2 }];
  assert.equal(chooseDraw(hand, 2), 'deck');
  assert.equal(chooseDraw(hand, 3), 'deck');
  assert.equal(chooseDraw([{ handSlotId: 1, cardId: null }], 3), 'discard');
  assert.equal(chooseDraw([], 53), 'deck');
  assert.equal(chooseDraw([], 26), 'discard'); // Red king lowers zero to -1
});
