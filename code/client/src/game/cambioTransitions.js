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
 */
export function startFinalMatchGrace(state) {
  if (state.stage !== 'finalRound' || state.turnPlayerId === null) return state;
  return { ...state, turnPlayerId: null, awaitingTurn: false };
}
