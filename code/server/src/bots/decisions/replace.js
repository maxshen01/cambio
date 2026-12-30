// Estimate hand improvements from remembered faces and the fixed card catalogue.
import { createDeck } from '../../game/deck.js';
import { scoreCard } from '../../game/scoring.js';
import { UNKNOWN_CARD_VALUE } from '../config.js';

const scores = new Map(createDeck().map(card => [card.cardId, scoreCard(card)]));

/** @param {number | null} cardId */
export function estimatedValue(cardId) {
  if (cardId === null) return UNKNOWN_CARD_VALUE;
  const score = scores.get(cardId);
  if (score === undefined) throw new Error('Unknown card ID');
  return score;
}

/** A discard pickup is binding even if matching changed the hand during the delay.
 * @param {import('../memory.js').Hand} hand
 * @param {number} cardId
 * @param {'deck' | 'discard'} source
 */
export function chooseReplacement(hand, cardId, source = 'deck') {
  let best = source === 'discard' ? -Infinity : estimatedValue(cardId);
  let target = null;
  for (const slot of hand) {
    const value = estimatedValue(slot.cardId);
    if (value > best) {
      best = value;
      target = slot.handSlotId;
    }
  }
  return target;
}
