// Cambio declarations and the end of final-turn play.
/** @param {import('./gameClientState.js').GameClientState} state
 * @param {string} playerId
 */
export function receiveCambioCalled(state, playerId) {
  if (state.stage !== 'active' || state.turnPlayerId !== playerId || state.cambioCalledBy !== null) return state;
  return { ...state, cambioCalledBy: playerId };
}

/** The preceding resolution already updated the pile and match allowance.
 * @param {import('./gameClientState.js').GameClientState} state
 * @param {number} durationMs
 */
export function startFinalMatchGrace(state, durationMs) {
  if (state.stage !== 'finalRound' || state.turnPlayerId === null || state.connection !== 'connected'
    || !Number.isSafeInteger(durationMs) || durationMs <= 0) return state;
  return { ...state, turnPlayerId: null, awaitingTurn: false, finalMatchGrace: { durationMs, expired: false } };
}

/** Stop new attempts while keeping the live round open for authoritative results.
 * @param {import('./gameClientState.js').GameClientState} state
 */
export function expireFinalMatchGrace(state) {
  if (!state.finalMatchGrace || state.finalMatchGrace.expired) return state;
  return { ...state, finalMatchGrace: { ...state.finalMatchGrace, expired: true } };
}
