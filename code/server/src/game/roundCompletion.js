// Finish a settled round once. The saved public result owns all of its data.
import { isFinalMatchingComplete } from './matchSettlement.js';
import { clearDrawnCard } from './player.js';
import { scoreRound } from './scoring.js';
import { playersInSeatOrder } from './seats.js';
import { hasFullTable } from './selectors.js';
import { toPlayerSummary } from './views/lobbyView.js';

/** @typedef {import('../../../shared/protocol.js').RoundOverView} RoundOverView */

/** Freeze the detached JSON tree, including hand slots, summaries and scores.
 * @param {object} value
 */
function freezeResult(value) {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object') freezeResult(child);
  }
  Object.freeze(value);
}

/** @param {import('./types.js').GameState} state
 * @returns {RoundOverView | null}
 */
export function completeRound(state) {
  if (!isFinalMatchingComplete(state)) return null;
  if (!hasFullTable(state) || state.cambioCalledBy === null) {
    throw new Error('Cannot score an incomplete table');
  }

  const { scores, winners } = scoreRound(state.players);
  const players = playersInSeatOrder(state.players);
  const top = state.discardPile.cards.at(-1);
  /** @type {RoundOverView} */
  const result = {
    phase: 'roundOver', cambioCalledBy: state.cambioCalledBy, scores, winners,
    players: players.map(player => ({
      summary: { ...toPlayerSummary(player), isReady: false },
      hand: player.hand.map(({ handSlotId, card }) => ({
        playerId: player.id, handSlotId, faceUp: true, cardId: card.cardId,
      })),
    })),
    discardTop: top ? { cardId: top.cardId } : null,
    drawnCard: null, drawnFrom: null, turnPlayerId: null, turnStep: null,
    powerPrompt: null, matchStage: null, giftPrompt: null,
    matchingAllowed: false, finalMatchGraceActive: false,
  };
  freezeResult(result);

  // Commit only after the entire result has been built successfully.
  players.forEach((player, index) => {
    clearDrawnCard(player);
    player.isReady = false;
    player.score = scores[index].score;
  });
  state.matchAttemptedBy.clear();
  Object.assign(state, {
    phase: 'roundOver', turn: null, turnStep: null, pendingPower: null, pendingMatch: null,
    finalMatchGraceDeadline: null, winners: [...winners], completedResult: result,
  });
  return result;
}
