// Calculate results from remaining hand cards without changing the room.
import { playersInSeatOrder } from './seats.js';

/** Jokers have rank zero. Only red queens and kings differ from their rank.
 * @param {import('./types.js').Card} card
 */
export function scoreCard({ rank, suit }) {
  if (suit === 'hearts' || suit === 'diamonds') {
    if (rank === 12) return -2;
    if (rank === 13) return -1;
  }
  return rank;
}

/** @param {import('./types.js').HandSlot[]} hand */
export function scoreHand(hand) {
  return hand.reduce((total, slot) => total + scoreCard(slot.card), 0);
}

/** Return scores and joint winner IDs in seat order.
 * @param {import('./types.js').Player[]} players
 */
export function scoreRound(players) {
  const scores = playersInSeatOrder(players).map(({ id, hand }) => ({
    playerId: id, score: scoreHand(hand), cardCount: hand.length,
  }));
  const lowest = Math.min(...scores.map(entry => entry.score));
  const leaders = scores.filter(entry => entry.score === lowest);
  const fewest = Math.min(...leaders.map(entry => entry.cardCount));
  const winners = leaders.filter(entry => entry.cardCount === fewest).map(entry => entry.playerId);
  return { scores, winners };
}
