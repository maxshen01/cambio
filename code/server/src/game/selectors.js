// Setup phase and eligibility checks. Hand contents validate a phase without defining it.
import { SEATS } from './seats.js';
/** @typedef {import("./types.js").GameState} GameState */

/** Whether joining and lobby readiness are still available. @param {GameState} state */
export function isUndealtLobby(state) {
  return state.phase === 'lobby' && state.players.every(player => player.hand.length === 0);
}

/** Identify the phase even if a damaged deal needs cancellation. @param {GameState} state */
export function isMemorization(state) {
  return state.phase === 'memorization';
}

/** Each seat must have exactly one connected occupant. @param {GameState} state */
export function hasFullTable(state) {
  return state.players.length === SEATS.length
    && state.players.every(player => player.connected)
    && SEATS.every(seat => state.players.some(player => player.seatId === seat));
}

/** Only complete opening hands can be confirmed or enter play. @param {GameState} state */
export function canConfirmMemorization(state) {
  return isMemorization(state) && hasFullTable(state)
    && state.players.every(player => player.hand.length === 4
      && [1, 2, 3, 4].every(id => player.hand.some(slot => slot.handSlotId === id && slot.card != null)));
}

/** Whether four players have ready marks, locking unready before the synchronous deal. @param {GameState} state */
export function isAllReady(state) {
  return state.players.filter(player => player.isReady).length === 4;
}
