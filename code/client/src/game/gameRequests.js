// Correlates one local gameplay request with its own confirmation or rejection.
import { sameSlot } from './powerPolicy.js';
/** @typedef {import('./gameClientState.js').GameClientState} State */
/** @typedef {import('./gameClientState.js').GameClientAction} Action */
/** @typedef {import('./gameClientState.js').GameplayRequest} Request */

/** Closing a queen/king peek opens its next stage locally; subsequent socket requests
 * remain ordered. All requests with explicit confirmations retain one shared lock.
 * @param {State} before @param {State} next @param {Action} action @returns {State}
 */
export function reconcileGameplayRequest(before, next, action) {
  const request = before.gameplayRequest;
  if (!request || next === before) return next;
  if (['gameAborted', 'dealReceived', 'connectionLost', 'connectionFailed', 'matchingSessionEnded'].includes(action.type)) return next;
  let finished = false;
  let retained = request;
  if (action.type === 'serverErrorReceived') {
    finished = requestErrorMatches(request, action.error.code);
    if (!finished) next = { ...next, powerPrompt: before.powerPrompt, pendingPowerAction: before.pendingPowerAction };
  }
  if (action.type === 'drawnCardReceived') finished = request.action === 'drawCard'
    && action.card.playerId === before.identity?.playerId && action.card.source === request.source;
  if (action.type === 'matchResultReceived' && request.action === 'attemptMatch'
    && action.notice.whoFlipped === before.identity?.playerId && request.target && sameSlot(request.target, action.notice.target)) {
    finished = action.notice.outcome !== 'wrong';
    if (!finished) retained = { ...request, awaitingPenalty: true };
  }
  if (action.type === 'penaltyCardReceived') {
    finished = request.action === 'attemptMatch' && Boolean(request.awaitingPenalty) && action.notice.target.playerId === before.identity?.playerId
      || request.action === 'chooseCardToGive' && before.pendingMatch?.stage === 'awaitingPenalty'
      && before.pendingMatch.matcherPlayerId === before.identity?.playerId && next.pendingMatch === null;
  }
  if (action.type === 'powerActivated') finished = request.action === 'usePower' && action.notice.playerId === before.identity?.playerId;
  if (action.type === 'powerPeekResult') finished = request.action === 'choosePowerTargets'
    && before.turnPlayerId === before.identity?.playerId && next.powerPeekTargets !== before.powerPeekTargets;
  if (action.type === 'turnChanged') finished = ['discardDrawnCard', 'swapDrawnCard', 'skipPower', 'finishPowerPeek', 'choosePowerTargets', 'choosePowerSwap'].includes(request.action)
    && before.turnPlayerId === before.identity?.playerId && before.awaitingTurn;
  return { ...next, gameplayRequest: finished ? null : retained, turnPending: !finished };
}

/** Errors are requester-only, but a delayed error from a different action must not
 * release the current request. The protocol supplies codes rather than request IDs.
 * @param {Request} request @param {import('../../../shared/protocol.js').GameErrorCode} code
 */
function requestErrorMatches(request, code) {
  if (code === 'NOT_IN_ROOM') return true;
  if (request.action === 'attemptMatch') return ['MATCH_NOT_AVAILABLE', 'INVALID_MATCH_TARGET'].includes(code);
  if (request.action === 'chooseCardToGive') return ['GIFT_NOT_AVAILABLE', 'INVALID_GIFT_TARGET'].includes(code);
  if (code === 'NOT_YOUR_TURN' || code === 'MATCH_RESOLVING') return true;
  if (request.action === 'drawCard') return ['INVALID_DRAW_SOURCE', 'DRAW_NOT_AVAILABLE', 'DECK_EMPTY', 'DISCARD_EMPTY'].includes(code);
  if (request.action === 'swapDrawnCard' || request.action === 'discardDrawnCard') {
    return ['RESOLUTION_NOT_AVAILABLE', 'NO_DRAWN_CARD', ...(request.action === 'swapDrawnCard' ? ['INVALID_TARGET'] : ['MUST_SWAP_DISCARD_DRAW', 'POWER_CHOICE_REQUIRED'])].includes(code);
  }
  return ['POWER_NOT_AVAILABLE', 'INVALID_POWER_ACTION', 'INVALID_POWER_TARGET', 'INVALID_TARGET_COUNT', 'SWAP_NOT_ALLOWED'].includes(code);
}
