// Constructs fresh room state and resets setup while retaining seated player identities.
import { resetPlayerForRound } from './player.js';
import { DEFAULT_FINAL_MATCH_GRACE_MS } from '../config.js';

/** Create an empty, undealt room. Other game fields start without a pending turn or action.
 * @param {number} [finalMatchGraceMs] Room setting retained across deals and resets.
 * @returns {import("./types.js").GameState}
 */
export function createGameState(finalMatchGraceMs = DEFAULT_FINAL_MATCH_GRACE_MS) {
  return {
    players: [],
    deck: { cards: [] },
    discardPile: { cards: [], topMatchStatus: null },
    turn: null,
    turnStep: null,
    pendingPower: null,
    pendingMatch: null,
    matchAttemptedBy: new Set(),
    phase: 'waitingForPlayers',
    cambioCalledBy: null,
    finalMatchGraceMs,
    finalMatchGraceDeadline: null,
    winners: [],
    completedResult: null,
  };
}

/** Clear every round field and ready mark, preserving the shared state and player objects.
 * @param {import('./types.js').GameState} state
 * @param {import('./types.js').Player[]} players
 */
export function resetSetup(state, players) {
  Object.assign(state, createGameState(state.finalMatchGraceMs), { players });
  for (const player of players) {
    resetPlayerForRound(player);
  }
}
