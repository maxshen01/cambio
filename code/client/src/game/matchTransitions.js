// Temporary match reveals and public settlement stay separate from baseline hand visibility.
import { sameSlot } from './powerPolicy.js';
import { isPlayingStage } from './gameSelectors.js';
/** @typedef {import('./gameClientState.js').GameClientState} State */
/** @typedef {import('../../../shared/protocol.js').HandSlotRef} Ref */

/** Reset round/session matching data, retaining the monotonic reveal ID in its owner. */
export function clearedMatchingState() {
  return { finalMatchGrace: null, awaitingMatchEffect: false, matchAttempted: false, pendingMatch: null,
    matchFlips: /** @type {import('./gameClientState.js').MatchFlip[]} */ ([]),
    matchFeedback: null, handLimitWarning: null };
}

/** @param {State} state */
function live(state) {
  return state.connection === 'connected' && isPlayingStage(state) && Boolean(state.identity)
    && state.players.some(player => player.playerId === state.identity?.playerId);
}

/** @param {State} state @param {Ref[]} slots */
export function withoutSlotFlips(state, slots) {
  return state.matchFlips.filter(flip => !slots.some(slot => sameSlot(flip.card, slot)));
}

/** An authorized flip never writes a face into the baseline hand.
 * @param {State} state @param {import('../../../shared/protocol.js').CardView} card @returns {State}
 */
export function receiveMatchFlip(state, card) {
  if (!live(state) || state.resolvingPower || !state.discardTop || !card.faceUp
    || !state.cards.some(slot => sameSlot(slot, card))) return state;
  const id = state.matchFlipId + 1;
  return { ...state, awaitingMatchEffect: Boolean(state.finalMatchGrace),
    matchFlipId: id, matchFlips: [...withoutSlotFlips(state, [card]), {
    id, card: { playerId: card.playerId, handSlotId: card.handSlotId, faceUp: /** @type {const} */ (true), cardId: card.cardId },
  }] };
}

/** Apply the authoritative result even when its temporary reveal is absent or expired.
 * @param {State} state @param {import('../../../shared/protocol.js').Match} notice @returns {State}
 */
export function receiveMatchResult(state, notice) {
  if (!live(state) || state.resolvingPower || !state.discardTop
    || !state.cards.some(slot => sameSlot(slot, notice.target))
    || !state.players.some(player => player.playerId === notice.whoFlipped)) return state;
  const id = state.matchFeedbackId + 1;
  // A winning opponent match with an empty hand skips the gift but still costs a penalty.
  const immediatePenalty = notice.outcome === 'wrong' || (notice.outcome === 'won'
    && notice.whoFlipped !== notice.target.playerId && !notice.giftRequired);
  return { ...state,
    awaitingMatchEffect: Boolean(state.finalMatchGrace) && immediatePenalty,
    matchAttempted: state.matchAttempted || notice.whoFlipped === state.identity?.playerId,
    matchFeedbackId: id,
    matchFeedback: { id, result: notice },
    discardTop: notice.outcome === 'won' ? { cardId: notice.discardTop.cardId } : state.discardTop,
    cards: notice.outcome === 'won' ? state.cards.filter(card => !sameSlot(card, notice.target)) : state.cards,
    handLimitWarning: notice.outcome === 'won' && notice.target.playerId === state.identity?.playerId ? null : state.handLimitWarning,
    pendingMatch: notice.outcome === 'won' && notice.giftRequired ? {
      matcherPlayerId: notice.whoFlipped, recipientPlayerId: notice.target.playerId, stage: 'awaitingGift',
    } : state.pendingMatch,
  };
}

/** Gift arrival changes positions immediately; the following penalty ends settlement.
 * @param {State} state @param {import('../../../shared/protocol.js').CardGiven} notice @returns {State}
 */
export function receiveCardGiven(state, notice) {
  const pending = state.pendingMatch;
  if (!live(state) || pending?.stage !== 'awaitingGift' || pending.matcherPlayerId !== notice.from.playerId
    || pending.recipientPlayerId !== notice.to.playerId || !state.cards.some(card => sameSlot(card, notice.from))) return state;
  return { ...state, pendingMatch: { ...pending, stage: 'awaitingPenalty' },
    cards: [...state.cards.filter(card => !sameSlot(card, notice.from) && !sameSlot(card, notice.to)), { ...notice.to, faceUp: false }],
    matchFlips: withoutSlotFlips(state, [notice.from, notice.to]),
    handLimitWarning: notice.from.playerId === state.identity?.playerId ? null : state.handLimitWarning,
  };
}

/** Ignore incoming addition face metadata, even for the local recipient.
 * @param {State} state @param {import('../../../shared/protocol.js').PenaltyCardDrawn} notice @returns {State}
 */
export function receivePenalty(state, notice) {
  if (!live(state) || !state.players.some(player => player.playerId === notice.target.playerId)) return state;
  return { ...state,
    awaitingMatchEffect: false,
    cards: [...state.cards.filter(card => !sameSlot(card, notice.target)), { ...notice.target, faceUp: false }],
    matchFlips: withoutSlotFlips(state, [notice.target]),
    pendingMatch: state.pendingMatch?.stage === 'awaitingPenalty'
      && state.pendingMatch.recipientPlayerId === notice.target.playerId ? null : state.pendingMatch,
  };
}

/** @param {State} state @param {number} id @returns {State} */
export function expireMatchReveal(state, id) {
  if (!state.matchFlips.some(flip => flip.id === id)) return state;
  return { ...state, matchFlips: state.matchFlips.filter(flip => flip.id !== id) };
}

/** @param {State} state @param {import('../../../shared/protocol.js').HandLimitWarning} notice @returns {State} */
export function receiveHandLimitWarning(state, notice) {
  return live(state) ? { ...state, handLimitWarning: { cardCount: notice.cardCount, maxCards: notice.maxCards } } : state;
}
