// Mandatory hand additions with capacity/deck preflight before any gift transfer.
import { refillDeck } from './deck.js';

/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('./types.js').Player} Player */
/** @typedef {import('./types.js').HandSlot} HandSlot */
/** @typedef {{ kind: 'overflow', playerId: string } | { kind: 'penaltyUnavailable' }} AdditionFailure */
/** @typedef {{ kind: 'added', penalty: HandSlot, handLimitWarning: boolean }} PenaltyAddition */
/** @typedef {{ kind: 'given', fromHandSlotId: HandSlot['handSlotId'], gift: HandSlot,
 * penalty: HandSlot, handLimitWarning: boolean }} GiftAddition */

/** Stable slots are never renumbered; a full hand has no vacancy.
 * @param {Player} player
 * @returns {HandSlot['handSlotId'] | null}
 */
export function lowestVacantSlot(player) {
  for (const id of /** @type {const} */ ([1, 2, 3, 4, 5, 6, 7, 8])) {
    if (!player.hand.some(slot => slot.handSlotId === id)) return id;
  }
  return null;
}

/** Check current capacity and ordinary refill availability without touching either pile.
 * Failures are recovery outcomes, not requester validation errors. Callers must settle
 * synchronously against current state rather than retain a prepared transaction.
 * @param {GameState} state @param {Player} recipient @param {1 | 2} additions
 * @returns {AdditionFailure | null}
 */
function preparePenalty(state, recipient, additions) {
  if (recipient.hand.length + additions > 8) return { kind: 'overflow', playerId: recipient.id };
  if (!state.deck.cards.length && state.discardPile.cards.length < 3) return { kind: 'penaltyUnavailable' };
  return null;
}

/** @param {Player} player @param {import('./types.js').Card} card @returns {HandSlot} */
export function addToHand(player, card) {
  const handSlotId = lowestVacantSlot(player);
  if (handSlotId === null) throw new Error('No vacant slot after addition preflight');
  const slot = { handSlotId, card };
  player.hand.push(slot);
  return slot;
}

/** Draw straight into the hand; the ordinary pending draw and powers stay untouched.
 * @param {GameState} state @param {Player} recipient @param {() => number} random
 * @returns {HandSlot}
 */
function commitPenalty(state, recipient, random) {
  if (!state.deck.cards.length) refillDeck(state, random);
  const card = state.deck.cards.pop();
  if (!card) throw new Error('Mandatory penalty missing after addition preflight');
  const penalty = addToHand(recipient, card);
  refillDeck(state, random);
  return penalty;
}

/** Add a mandatory penalty or report the recovery required without mutation.
 * Reaching eight warns on each addition from below eight, without a sticky warning flag.
 * @param {GameState} state @param {Player} recipient @param {() => number} [random]
 * @returns {PenaltyAddition | AdditionFailure}
 */
export function addPenaltyCard(state, recipient, random = Math.random) {
  const failure = preparePenalty(state, recipient, 1);
  if (failure) return failure;
  const penalty = commitPenalty(state, recipient, random);
  return { kind: 'added', penalty, handLimitWarning: recipient.hand.length === 8 };
}

/** Preflight both additions against current hands/deck, then give first and penalize.
 * Invalid choices and recovery failures leave hands, piles, and turn fields unchanged.
 * The caller owns match validation, settlement cleanup, and public projections.
 * @param {GameState} state @param {Player} giver @param {Player} recipient
 * @param {HandSlot['handSlotId']} handSlotId @param {() => number} [random]
 * @returns {GiftAddition | AdditionFailure | { kind: 'invalidGift' }}
 */
export function giveCardWithPenalty(state, giver, recipient, handSlotId, random = Math.random) {
  const index = giver.hand.findIndex(slot => slot.handSlotId === handSlotId);
  if (giver === recipient || index === -1) return { kind: 'invalidGift' };
  const failure = preparePenalty(state, recipient, 2);
  if (failure) return failure;
  const [given] = giver.hand.splice(index, 1);
  const gift = addToHand(recipient, given.card);
  const penalty = commitPenalty(state, recipient, random);
  return { kind: 'given', fromHandSlotId: given.handSlotId, gift, penalty,
    handLimitWarning: recipient.hand.length === 8 };
}
