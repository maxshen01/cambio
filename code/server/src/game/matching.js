// Server-only match decisions; additions, gift settlement, and socket publication are separate.
import { DomainError } from './domainError.js';

/** @typedef {import('./types.js').GameState} GameState */
/** @typedef {import('../../../shared/protocol.js').HandSlotRef} HandSlotRef */
/** @typedef {'won' | 'sameRankNoEffect' | 'wrong' | 'ineligible'} MatchOutcome */
/** @typedef {{ flip: HandSlotRef & { faceUp: true, cardId: number },
 * result: { target: HandSlotRef, whoFlipped: string, outcome: MatchOutcome } }} MatchDecision */

/** Validate first, consume exactly one allowance, and decide against the current top.
 * Capture the authorized flip before removing a winner; matched cards leave circulation.
 * This decision primitive does not apply penalties or create a pending gift. A later
 * settlement action must finish those effects before exposing matching over sockets.
 * @param {GameState} state @param {string} id @param {unknown} payload
 * @returns {MatchDecision}
 */
export function resolveMatchAttempt(state, id, payload) {
  const matcher = state.players.find(player => player.id === id && player.connected);
  if (!matcher) throw new DomainError('NOT_IN_ROOM', 'You are not in this room.');
  const top = state.discardPile.cards.at(-1);
  if (state.phase !== 'active' || state.turnStep === 'resolvingPower'
    || state.matchAttemptedBy.has(id) || !top) {
    throw new DomainError('MATCH_NOT_AVAILABLE', 'Matching is not available right now.');
  }
  const { player, slot, target } = matchTarget(state, payload);
  const flip = { ...target, faceUp: /** @type {const} */ (true), cardId: slot.card.cardId };
  state.matchAttemptedBy.add(id);
  const outcome = matchOutcome(state.discardPile.topMatchStatus, slot.card.rank === top.rank);
  if (outcome === 'won') {
    player.hand.splice(player.hand.indexOf(slot), 1);
    state.discardPile.topMatchStatus = 'matched';
  }
  return { flip, result: { target, whoFlipped: id, outcome } };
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
