import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeck } from '../../src/game/deck.js';
import { scoreCard, scoreHand, scoreRound } from '../../src/game/scoring.js';
import { playersWithHands } from '../helpers/scoring.js';

test('both decks score every suit, rank and joker face', () => {
  const black = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  const red = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, -2, -1];
  const pack = [...black, ...red, ...red, ...black, 0, 0];
  assert.deepEqual(createDeck().map(scoreCard), [...pack, ...pack]);
});

test('empty and balanced hands score zero, and duplicate red queens both count', () => {
  const [empty, balanced, negative] = playersWithHands([], [1, 26], [38, 38, 39, 53]);
  assert.equal(scoreHand(empty.hand), 0);
  assert.equal(scoreHand(balanced.hand), 0);
  assert.equal(scoreHand(negative.hand), -5);
});

test('a negative hand beats an empty hand and the eight-card caller loses without a penalty', () => {
  const players = playersWithHands([7, 8, 9, 10, 11, 12, 13, 54], [], [38, 26, 53], [4]);
  players[0].calledCambio = true;
  players[3].hand[0].handSlotId = 8;
  const before = structuredClone(players);
  assert.deepEqual(scoreRound(players), {
    scores: [
      { playerId: 'p1', score: 70, cardCount: 8 },
      { playerId: 'p2', score: 0, cardCount: 0 },
      { playerId: 'p3', score: -3, cardCount: 3 },
      { playerId: 'p4', score: 4, cardCount: 1 },
    ],
    winners: ['p3'],
  });
  assert.deepEqual(players, before);
});

test('scoring never consults powers, even on a hand of powered cards', () => {
  const [player] = playersWithHands([7, 8, 9, 10, 11, 12, 13]);
  for (const { card } of player.hand) {
    Object.defineProperty(card, 'power', { get() { assert.fail('Scoring accessed a power'); } });
  }
  assert.equal(scoreHand(player.hand), 70);
});

test('an empty hand wins a zero-point tie against a joker and a balanced hand', () => {
  const players = playersWithHands([53], [2, 25], [], [1]);
  assert.deepEqual(scoreRound(players).winners, ['p3']);
});

test('only the shortest lowest-scoring hands share victory, in seat order', () => {
  const [a, b, c, d] = playersWithHands([1, 2], [3, 54], [4], [1, 14, 40]);
  const players = [d, c, b, a];
  const { scores, winners } = scoreRound(players);
  assert.deepEqual(scores.map(entry => entry.playerId), ['p1', 'p2', 'p3', 'p4']);
  assert.deepEqual(winners, ['p1', 'p2']);
  assert.deepEqual(players, [d, c, b, a]);
});
