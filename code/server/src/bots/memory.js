// Each bot builds its own hand knowledge from the faces it was allowed to see.
import { MEMORY_ACCURACY } from './config.js';

/** @typedef {import('../../../shared/protocol.js').HandSlotRef} Slot */
/** @typedef {import('../../../shared/protocol.js').CardView} CardView */
/** @typedef {{ handSlotId: Slot['handSlotId'], cardId: number | null }[]} Hand */

/** @param {Slot} slot */
function key({ playerId, handSlotId }) {
  return `${playerId}:${handSlotId}`;
}

/** An occupied slot holds a remembered card ID or null. Missing slots are empty.
 * @param {() => number} random
 */
export function createMemory(random = Math.random) {
  /** @type {Map<string, number | null>} */
  const cards = new Map();
  /** @type {number | null} */
  let drawnCardId = null;
  /** @type {number | null} */
  let discardTopId = null;

  /** @param {import('../../../shared/protocol.js').DiscardPileUpdated} notice */
  function updateDiscard({ top }) {
    discardTopId = top?.cardId ?? null;
  }

  function clearDraw() {
    drawnCardId = null;
  }

  /** Activating a power makes even an opponent's deck draw public.
   * @param {import('../../../shared/protocol.js').PowerActivated} notice */
  function activatePower({ cardId }) {
    drawnCardId = cardId;
  }

  function reset() {
    cards.clear();
    clearDraw();
    discardTopId = null;
  }

  /** @param {Slot} slot */
  function getCard(slot) {
    return cards.get(key(slot));
  }

  /** Keep stable slot numbers even after matches leave gaps.
   * @param {string} playerId
   * @returns {Hand} */
  function getHand(playerId) {
    const hand = [];
    for (const handSlotId of /** @type {const} */ ([1, 2, 3, 4, 5, 6, 7, 8])) {
      const cardId = getCard({ playerId, handSlotId });
      if (cardId !== undefined) hand.push({ handSlotId, cardId });
    }
    return hand;
  }

  /** Hidden peek notices do not change anything the observer already knows.
   * @param {CardView} card */
  function reveal(card) {
    if (!card.faceUp || getCard(card) === card.cardId) return;
    cards.set(key(card), random() < MEMORY_ACCURACY ? card.cardId : null);
  }

  /** @param {CardView[]} opening */
  function deal(opening) {
    reset();
    for (const card of opening) {
      cards.set(key(card), null);
      reveal(card);
    }
  }

  /** @param {import('../../../shared/protocol.js').CardDrawnNotice} card */
  function draw(card) {
    if (card.placedHandSlotId !== undefined) {
      clearDraw();
      reveal({ ...card, handSlotId: card.placedHandSlotId });
      return;
    }
    // A visible draw stays available until it is placed or discarded.
    drawnCardId = card.faceUp ? card.cardId : null;
  }

  /** @param {import('../../../shared/protocol.js').CardSwapNotice} notice */
  function swap(notice) {
    if (notice.kind === 'drawn') {
      cards.set(key(notice.target), null);
      if (drawnCardId !== null) reveal({ ...notice.target, faceUp: true, cardId: drawnCardId });
      clearDraw();
      return;
    }
    const { first, second } = notice;
    const previous = getCard(first);
    cards.set(key(first), getCard(second) ?? null);
    cards.set(key(second), previous ?? null);
  }

  /** @param {import('../../../shared/protocol.js').CardGiven} gift */
  function give({ from, to }) {
    cards.set(key(to), getCard(from) ?? null);
    cards.delete(key(from));
  }

  /** @param {Slot} target */
  function addPenalty(target) {
    cards.set(key(target), null);
  }

  /** @param {import('../../../shared/protocol.js').Match} result */
  function match({ outcome, target, discardTop }) {
    if (outcome !== 'won') return;
    cards.delete(key(target));
    discardTopId = discardTop.cardId;
  }

  return {
    deal, getCard, getHand, reveal, draw, activatePower, clearDraw, updateDiscard, swap, give, addPenalty, match, reset,
    get drawnCardId() { return drawnCardId; },
    get discardTopId() { return discardTopId; },
  };
}
