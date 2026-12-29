// Coordinates match decisions, mandatory gifts, and penalties without advancing the turn.
import { resolveMatchAttempt } from './matching.js';
import { addPenaltyCard, giveCardWithPenalty } from './handAdditions.js';
import { DomainError } from './domainError.js';
import { isLiveGame } from './recovery.js';

/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('./types.js').Player} Player */
/** @typedef {import('../../../shared/protocol.js').HandSlotRef} HandSlotRef */
/** @typedef {import('./handAdditions.js').AdditionFailure} AdditionFailure */
/** @typedef {{ target: HandSlotRef, handLimitWarning: boolean }} PenaltyEffect */
/** @typedef {import('./matching.js').MatchDecision & {
 * result: import('../../../shared/protocol.js').Match,
 * penalty: PenaltyEffect | null, recovery: AdditionFailure | null }} MatchAttempt */
/** @typedef {{ kind: 'settled', from: HandSlotRef, to: HandSlotRef, penalty: PenaltyEffect } | AdditionFailure} GiftSettlement */

/** Apply a complete accepted attempt. Recovery failures retain the decision so the
 * adapter can publish flip/result before aborting; no failed addition is published.
 * Only slot references leave addition helpers here, never gift or penalty faces.
 * @param {GameState} state @param {string} id @param {unknown} payload
 * @param {() => number} [random] @param {() => number} [now] @returns {MatchAttempt}
 */
export function attemptMatch(state, id, payload, random = Math.random, now = Date.now) {
  const decision = resolveMatchAttempt(state, id, payload, random, now);
  const matcher = state.players.find(player => player.id === id);
  if (!matcher) throw new Error('Matcher missing after match validation');
  const opponentWin = decision.result.outcome === 'won' && decision.result.target.playerId !== id;
  const giftRequired = opponentWin && matcher.hand.length > 0;
  /** @type {PenaltyEffect | null} */
  let penalty = null;
  /** @type {AdditionFailure | null} */
  let recovery = null;
  if (giftRequired) {
    state.pendingMatch = { matcherPlayerId: id, recipientPlayerId: decision.result.target.playerId, stage: 'awaitingGift' };
  } else if (decision.result.outcome === 'wrong' || opponentWin) {
    const recipient = opponentWin ? state.players.find(player => player.id === decision.result.target.playerId) : matcher;
    if (!recipient) throw new Error('Penalty recipient missing after match validation');
    const addition = addPenaltyCard(state, recipient, random);
    if (addition.kind === 'added') {
      penalty = penaltyEffect(recipient.id, addition.penalty.handSlotId, addition.handLimitWarning);
    } else recovery = addition;
  }
  const { target, whoFlipped, outcome } = decision.result;
  const common = { target, whoFlipped, giftRequired };
  /** @type {import('../../../shared/protocol.js').Match} */
  let result;
  if (outcome === 'won') {
    const top = state.discardPile.cards.at(-1);
    if (!top) throw new Error('Winning match missing its discard');
    result = { ...common, outcome, discardTop: { cardId: top.cardId } };
  } else {
    result = { ...common, outcome };
  }
  return { flip: decision.flip, result, penalty, recovery };
}

/** Only a gift can outlast the deadline. Its pending flag covers both additions.
 * @param {GameState} state @param {() => number} [now]
 */
export function isFinalMatchingComplete(state, now = Date.now) {
  return state.phase === 'finalRound' && state.finalMatchGraceDeadline !== null
    && now() >= state.finalMatchGraceDeadline && state.pendingMatch === null;
}

/** Revalidate a mandatory gift against current state, then commit both additions.
 * Expected failures preserve the pending gift and transfer nothing; the adapter must
 * abort on recovery outcomes. Accepted gifts remain mandatory even after grace expires.
 * @param {GameState} state @param {string} id @param {unknown} payload
 * @param {() => number} [random] @returns {GiftSettlement}
 */
export function chooseCardToGive(state, id, payload, random = Math.random) {
  const giver = state.players.find(player => player.id === id && player.connected);
  if (!giver) throw new DomainError('NOT_IN_ROOM', 'You are not in this room.');
  const pending = state.pendingMatch;
  if (!isLiveGame(state) || pending?.stage !== 'awaitingGift' || pending.matcherPlayerId !== id) {
    throw new DomainError('GIFT_NOT_AVAILABLE', 'You have no gift to choose right now.');
  }
  const slot = giftSlot(giver, payload);
  const recipient = state.players.find(player => player.id === pending.recipientPlayerId && player.connected);
  if (!recipient) throw new Error('Gift recipient missing during settlement');
  const addition = giveCardWithPenalty(state, giver, recipient, slot.handSlotId, random);
  if (addition.kind === 'invalidGift') throw new DomainError('INVALID_GIFT_TARGET', 'Choose an occupied card in your own hand.');
  if (addition.kind !== 'given') return addition;
  state.pendingMatch = null;
  return {
    kind: 'settled',
    from: { playerId: id, handSlotId: addition.fromHandSlotId },
    to: { playerId: recipient.id, handSlotId: addition.gift.handSlotId },
    penalty: penaltyEffect(recipient.id, addition.penalty.handSlotId, addition.handLimitWarning),
  };
}

/** @param {Player} giver @param {unknown} payload */
function giftSlot(giver, payload) {
  const target = payload && typeof payload === 'object' && !Array.isArray(payload)
    && 'target' in payload ? payload.target : null;
  if (target && typeof target === 'object' && !Array.isArray(target)
    && 'playerId' in target && target.playerId === giver.id && 'handSlotId' in target) {
    const slot = giver.hand.find(slot => slot.handSlotId === target.handSlotId);
    if (slot) return slot;
  }
  throw new DomainError('INVALID_GIFT_TARGET', 'Choose an occupied card in your own hand.');
}

/** @param {string} playerId @param {HandSlotRef['handSlotId']} handSlotId
 * @param {boolean} handLimitWarning @returns {PenaltyEffect}
 */
function penaltyEffect(playerId, handSlotId, handLimitWarning) {
  return { target: { playerId, handSlotId }, handLimitWarning };
}
