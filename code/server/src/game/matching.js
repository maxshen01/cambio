// Server-only match decisions; additions, gift settlement, and socket publication are separate.
import { refillDeck } from './deck.js';
import { DomainError } from './domainError.js';
import { isLiveGame } from './recovery.js';

/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('../../../shared/protocol.js').HandSlotRef} HandSlotRef */
/** @typedef {import('../../../shared/protocol.js').Match['outcome']} MatchOutcome */
/** @typedef {{ flip: HandSlotRef & { faceUp: true, cardId: number },
 * result: { target: HandSlotRef, whoFlipped: string, outcome: MatchOutcome } }} MatchDecision */

/** Validate first, consume exactly one allowance, and decide against the current top.
 * A winning placement changes the top without starting a new round of attempts.
 * This decision primitive does not apply penalties or create a pending gift.
 * matchSettlement.js owns the complete action and its mandatory additions.
 * @param {GameState} state @param {string} id @param {unknown} payload
 * @param {() => number} [random] @param {() => number} [now]
 * @returns {MatchDecision}
 */
export function resolveMatchAttempt(state, id, payload, random = Math.random, now = Date.now) {
  const withinWindow = isMatchWindowOpen(state, now);
  const matcher = state.players.find(player => player.id === id && player.connected);
  if (!matcher) throw new DomainError('NOT_IN_ROOM', 'You are not in this room.');
  const top = state.discardPile.cards.at(-1);
  if (!withinWindow || state.turnStep === 'resolvingPower'
    || matcher.drawnCard || state.matchAttemptedBy.has(id) || !top) {
    throw new DomainError('MATCH_NOT_AVAILABLE', 'Matching is not available right now.');
  }
  const { player, slot, target } = matchTarget(state, payload);
  const flip = { ...target, faceUp: /** @type {const} */ (true), cardId: slot.card.cardId };
  state.matchAttemptedBy.add(id);
  const outcome = matchOutcome(state.discardPile.topMatchStatus, slot.card.rank === top.rank);
  if (outcome === 'won') {
    player.hand.splice(player.hand.indexOf(slot), 1);
    state.discardPile.cards.push(slot.card);
    state.discardPile.topMatchStatus = 'matched';
    refillDeck(state, random);
  }
  return { flip, result: { target, whoFlipped: id, outcome } };
}

/** Only final grace allows a match without a turn. Check once before resolving the flip.
 * @param {GameState} state @param {() => number} now
 */
function isMatchWindowOpen(state, now) {
  if (state.finalMatchGraceDeadline === null) return isLiveGame(state) && state.turn !== null;
  return state.phase === 'finalRound' && now() < state.finalMatchGraceDeadline;
}

/** Resolve occupancy from current server state, without trusting client card metadata.
 * @param {GameState} state @param {unknown} payload
 */
function matchTarget(state, payload) {
  const target = payload && typeof payload === 'object' && !Array.isArray(payload)
    && 'target' in payload ? payload.target : null;
  if (target && typeof target === 'object' && !Array.isArray(target)) {
    const player = 'playerId' in target ? state.players.find(player => player.id === target.playerId) : null;
    const slot = player && 'handSlotId' in target ? player.hand.find(slot => slot.handSlotId === target.handSlotId) : null;
    if (player && slot) return { player, slot, target: { playerId: player.id, handSlotId: slot.handSlotId } };
  }
  throw new DomainError('INVALID_MATCH_TARGET', 'Choose an occupied hand slot.');
}

/** Exposed older tops never incur a penalty, even when the ranks differ.
 * @param {GameState['discardPile']['topMatchStatus']} status @param {boolean} sameRank
 * @returns {MatchOutcome}
 */
function matchOutcome(status, sameRank) {
  if (status === 'exposed') return 'ineligible';
  if (!sameRank) return 'wrong';
  return status === 'eligible' ? 'won' : 'sameRankNoEffect';
}
