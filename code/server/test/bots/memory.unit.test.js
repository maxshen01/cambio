import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemory } from '../../src/bots/memory.js';

const own = { playerId: 'self', handSlotId: 2 };
const other = { playerId: 'other', handSlotId: 2 };
const opening = [{ ...own, faceUp: true, cardId: 17 }, { ...other, faceUp: false }];

test('bots remember independently and distinguish unknown cards from empty slots', () => {
  const first = createMemory(() => 0.89);
  const second = createMemory(() => 0.9);
  first.deal(opening);
  second.deal(opening);
  assert.equal(first.getCard(own), 17);
  assert.equal(second.getCard(own), null);
  assert.equal(first.getCard(other), null);
  assert.equal(first.getCard({ ...other, handSlotId: 3 }), undefined);
});

test('a later reveal can restore a missed card and an observer peek cannot erase it', () => {
  let roll = 0.96;
  const memory = createMemory(() => roll);
  memory.deal(opening);
  assert.equal(memory.getCard(own), null);
  roll = 0;
  memory.reveal(opening[0]);
  assert.equal(memory.getCard(own), 17);
  roll = 0.99;
  memory.reveal(opening[0]);
  memory.reveal({ ...own, faceUp: false });
  assert.equal(memory.getCard(own), 17);
  memory.reveal({ ...own, faceUp: true, cardId: 28 });
  assert.equal(memory.getCard(own), null);
});

test('power swaps and gifts move existing knowledge without rerolling memory', () => {
  let roll = 0;
  const memory = createMemory(() => roll);
  memory.deal(opening);
  roll = 0.99;
  memory.swap({ kind: 'power', first: own, second: other });
  assert.equal(memory.getCard(own), null);
  assert.equal(memory.getCard(other), 17);
  const empty = { ...own, handSlotId: 4 };
  memory.give({ from: other, to: empty });
  assert.equal(memory.getCard(other), undefined);
  assert.equal(memory.getCard(empty), 17);
  memory.addPenalty(other);
  assert.equal(memory.getCard(other), null);
});

test('visible draws are usable immediately even when forgotten after replacement', () => {
  const memory = createMemory(() => 0.99);
  memory.deal(opening);
  memory.draw({ playerId: 'self', source: 'deck', faceUp: true, cardId: 8 });
  assert.equal(memory.drawnCardId, 8);
  memory.swap({ kind: 'drawn', target: own });
  assert.equal(memory.getCard(own), null);
  assert.equal(memory.drawnCardId, null);
});

test('a public discard pickup can be tracked but a hidden replacement invalidates the slot', () => {
  const memory = createMemory(() => 0);
  memory.deal(opening);
  const draw = { playerId: 'other', source: 'discard', faceUp: true, cardId: 3 };
  memory.draw(draw);
  memory.swap({ kind: 'drawn', target: other });
  assert.equal(memory.getCard(other), 3);
  memory.draw({ playerId: 'other', source: 'deck', faceUp: false });
  memory.swap({ kind: 'drawn', target: other });
  assert.equal(memory.getCard(other), null);
  memory.draw({ ...draw, playerId: 'empty', placedHandSlotId: 1 });
  assert.equal(memory.getCard({ playerId: 'empty', handSlotId: 1 }), 3);
  assert.equal(memory.drawnCardId, null);
});

test('only winning matches remove the flipped card, even with duplicate faces', () => {
  const memory = createMemory(() => 0);
  memory.deal(opening);
  memory.reveal({ ...other, faceUp: true, cardId: 17 });
  for (const outcome of ['wrong', 'ineligible', 'sameRankNoEffect']) {
    memory.match({ target: other, outcome });
    assert.equal(memory.getCard(other), 17);
  }
  memory.match({ target: other, outcome: 'won', discardTop: { cardId: 17 } });
  assert.equal(memory.getCard(other), undefined);
  assert.equal(memory.getCard(own), 17);
});

test('a new deal drops previous slots and pending draws', () => {
  const memory = createMemory(() => 0);
  memory.deal(opening);
  memory.draw({ playerId: 'self', source: 'deck', faceUp: true, cardId: 4 });
  memory.deal([{ ...own, faceUp: false }]);
  assert.equal(memory.getCard(own), null);
  assert.equal(memory.getCard(other), undefined);
  assert.equal(memory.drawnCardId, null);
});
