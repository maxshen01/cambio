// Applies internal actions to one consistent view; network effects live in the hooks.
import { acknowledgeCommand, acknowledgeJoin, rejectCommand, timeOutCommand } from './commandTransitions.js';
import { receiveCambioCalled, startFinalMatchGrace, expireFinalMatchGrace } from './cambioTransitions.js';
import {
  applyDeal, beginTurn, clearDisconnectedSession, confirmReadiness,
  receiveDrawnCard, receiveRoundOver, resolveDiscard, resolveSwap, returnToWaitingTable,
} from './gameTransitions.js';
import { clearedPowerState, activatePower, receivePowerPeek } from './powerTransitions.js';
import { clearedMatchingState, receiveMatchFlip, receiveMatchResult, receiveCardGiven,
  receivePenalty, receiveHandLimitWarning, expireMatchReveal } from './matchTransitions.js';
import { initialGameClientState } from './gameClientState.js';

/** Lost sessions cannot be restored by late actions.
 * @param {import('./gameClientState.js').GameClientState} state
 * @param {import('./gameClientState.js').GameClientAction} action
 * @returns {import('./gameClientState.js').GameClientState}
 */
export function gameClientReducer(state, action) {
  if (action.type === 'sessionReplaced') return initialGameClientState(action.connected);
  if (state.connection === 'lost') return state;

  switch (action.type) {
    // Connection and recovery
    case 'connectionEstablished':
      return { ...state, connection: 'connected', error: null };
    case 'connectionFailed':
      return connectionFailed(state);
    case 'connectionRetryStarted':
      return state.connection === 'failed' ? { ...state, connection: 'connecting', error: null } : state;
    case 'connectionLost':
      return clearDisconnectedSession(state);
    case 'gameAborted':
      return state.connection === 'connected' ? returnToWaitingTable(state, action.notice.lobby.players) : state;

    // Lobby and readiness
    case 'nameEdited':
      return { ...state, nameRevision: state.nameRevision + 1,
        error: state.error?.code === 'INVALID_NAME' ? null : state.error };
    case 'joinRequested':
      return { ...state, joinPending: true, submittedNameRevision: state.nameRevision, error: null };
    case 'joinAcknowledged':
      return acknowledgeJoin(state, action.identity);
    case 'playersReceived':
      return state.connection === 'connected' ? { ...state, players: action.players } : state;
    case 'playerDepartureReceived':
      if (state.connection !== 'connected') return state;
      return state.stage === 'memorization' ? returnToWaitingTable(state, action.players) : { ...state, players: action.players };
    case 'readyRequested':
      return { ...state, readyPending: true, error: null };
    case 'readinessReceived':
      return confirmReadiness(state, action.playerId, action.isReady);
    case 'dealReceived':
      return applyDeal(state, action.cards, action.dealId);

    // Command lifecycle
    case 'gameplayRequested':
      return { ...state, pendingRequest: action.request, error: null };
    case 'commandAcknowledged':
      return acknowledgeCommand(state, action.next);
    case 'commandRejected':
      return rejectCommand(state, action.error);
    case 'commandTimedOut':
      return timeOutCommand(state);

    // Turns
    case 'turnChanged':
      return beginTurn(state, action.playerId);
    case 'cambioCalled':
      return receiveCambioCalled(state, action.playerId);
    case 'finalMatchGraceStarted':
      return startFinalMatchGrace(state, action.durationMs);
    case 'finalMatchGraceExpired':
      return expireFinalMatchGrace(state);
    case 'roundOver':
      return receiveRoundOver(state, action.result);
    case 'drawnCardReceived':
      return receiveDrawnCard(state, action.card);
    case 'discardPileReceived':
      return resolveDiscard(state, action.top);
    case 'cardSwapReceived':
      return resolveSwap(state, action.notice);

    // Powers
    case 'powerActivated':
      return activatePower(state, action.notice);
    case 'powerPeekResult':
      return receivePowerPeek(state, action.notice);

    // Matching
    case 'matchFlipReceived':
      return receiveMatchFlip(state, action.card);
    case 'matchResultReceived':
      return receiveMatchResult(state, action.notice);
    case 'cardGivenReceived':
      return receiveCardGiven(state, action.notice);
    case 'penaltyCardReceived':
      return receivePenalty(state, action.notice);
    case 'handLimitWarningReceived':
      return receiveHandLimitWarning(state, action.notice);
    case 'matchFeedbackExpired':
      return state.matchFeedback?.id === action.id ? { ...state, matchFeedback: null } : state;
    case 'matchRevealExpired':
      return expireMatchReveal(state, action.id);
    case 'matchingSessionEnded':
      return { ...state, ...clearedMatchingState(), pendingRequest: null };
  }
}

/** @param {import('./gameClientState.js').GameClientState} state
 * @returns {import('./gameClientState.js').GameClientState}
 */
function connectionFailed(state) {
  return {
    ...state,
    ...clearedPowerState(),
    ...clearedMatchingState(),
    connection: 'failed',
    joinPending: false,
    readyPending: false,
    pendingRequest: null,
    error: { code: 'CONNECTION_FAILED', message: 'Unable to connect to the server.' },
  };
}
