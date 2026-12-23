// Build the same reducer action as useGameActions for local gameplay requests.
/** @param {import('../../src/game/gameClientState.js').GameplayRequest} request */
export function gameplayRequested(request) {
  return { type: 'gameplayRequested', request };
}
