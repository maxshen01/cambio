// Apply Cambio declarations without interrupting the current turn or gift.
/** @param {import('./gameClientState.js').GameClientState} state
 * @param {string} playerId
 */
export function receiveCambioCalled(state, playerId) {
  if (state.stage !== 'active' || state.turnPlayerId !== playerId || state.cambioCalledBy !== null) return state;
  return { ...state, cambioCalledBy: playerId };
}
