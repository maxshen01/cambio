// A discard is worth taking only if it lowers the estimated hand total.
import { DISCARD_THRESHOLD } from '../config.js';
import { chooseReplacement, estimatedValue } from './replace.js';

/** @param {import('../memory.js').Hand} hand
 * @param {number | null} discardTopId
 */
export function chooseDraw(hand, discardTopId) {
  if (discardTopId === null) return 'deck';
  const score = estimatedValue(discardTopId);
  if (score > DISCARD_THRESHOLD) return 'deck';
  // An empty hand takes the discard directly into slot one.
  if (!hand.length) return score < 0 ? 'discard' : 'deck';
  return chooseReplacement(hand, discardTopId) !== null ? 'discard' : 'deck';
}
