// Applies internal actions to one consistent view; network effects live in the hooks.
import {
  applyDeal, beginTurn, clearDisconnectedSession, confirmReadiness,
  receiveDrawnCard, resolveDiscard, resolveSwap, returnToLobby,
} from './gameTransitions.js';
import { clearedPowerState, activatePower, receivePowerPeek,
  requestPowerAction } from './powerTransitions.js';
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
    case 'connectionEstablished':
      return { ...state, connection: 'connected', error: null };
    case 'connectionFailed':
      return { ...state, ...clearedPowerState(), ...clearedMatchingState(), connection: 'failed', joinPending: false, readyPending: false, turnPending: false,
        error: { code: 'CONNECTION_FAILED', message: 'Unable to connect to the server.' } };
    case 'commandTimedOut':
      return { ...clearDisconnectedSession(state), error: { code: 'COMMAND_TIMEOUT',
        message: 'Request timed out. The outcome is unknown. Reload to rejoin.' } };
    case 'connectionLost':
      return clearDisconnectedSession(state);
    case 'connectionRetryStarted':
      return state.connection === 'failed' ? { ...state, connection: 'connecting', error: null } : state;
    case 'nameEdited':
      return { ...state, nameRevision: state.nameRevision + 1,
        error: state.error?.code === 'INVALID_NAME' ? null : state.error };
    case 'joinRequested':
      return { ...state, joinPending: true, submittedNameRevision: state.nameRevision, error: null };
    case 'joinAcknowledged':
      return state.connection === 'connected' && state.joinPending
        ? { ...state, joinPending: false, identity: action.identity } : state;
    case 'playersReceived':
      return state.connection === 'connected' ? { ...state, players: action.players } : state;
    case 'playerDepartureReceived':
      if (state.connection !== 'connected') return state;
      return state.stage === 'memorization' ? returnToLobby(state, action.players) : { ...state, players: action.players };
    case 'gameAborted':
      return state.connection === 'connected' ? returnToLobby(state, action.notice.lobby.players) : state;
    case 'dealReceived':
      return applyDeal(state, action.cards);
    case 'readinessReceived':
      return confirmReadiness(state, action.playerId, action.isReady);
    case 'turnChanged':
      return beginTurn(state, action.playerId);
    case 'gameplayRequested': {
      const powerAction = ['usePower', 'choosePowerTargets', 'choosePowerSwap', 'skipPower', 'finishPowerPeek'].includes(action.request.action)
        ? /** @type {import('./gameClientState.js').PowerAction} */ (action.request.action) : null;
      const next = powerAction ? requestPowerAction(state, powerAction) : { ...state, turnPending: true, error: null };
      return { ...next, gameplayRequest: action.request };
    }
    case 'matchFlipReceived': return receiveMatchFlip(state, action.card);
    case 'matchResultReceived': return receiveMatchResult(state, action.notice);
    case 'cardGivenReceived': return receiveCardGiven(state, action.notice);
    case 'penaltyCardReceived': return receivePenalty(state, action.notice);
    case 'handLimitWarningReceived': return receiveHandLimitWarning(state, action.notice);
    case 'matchFeedbackExpired':
      return state.matchFeedback?.id === action.id ? { ...state, matchFeedback: null } : state;
    case 'matchRevealExpired': return expireMatchReveal(state, action.id);
    case 'matchingSessionEnded': return { ...state, ...clearedMatchingState(), turnPending: false };
    case 'drawnCardReceived':
      return receiveDrawnCard(state, action.card);
    case 'discardPileReceived':
      return resolveDiscard(state, action.top);
    case 'cardSwapReceived':
      return resolveSwap(state, action.notice);
    case 'powerActivated':
      return activatePower(state, action.notice);
    case 'powerPeekResult':
      return receivePowerPeek(state, action.notice);
    case 'readyRequested':
      return { ...state, readyPending: true, error: null };
    case 'commandAcknowledged': {
      const swap = action.next === 'awaitingSwap' && state.gameplayRequest?.action === 'finishPowerPeek'
        && state.powerPrompt?.stage === 'viewingPeek';
      return { ...state, readyPending: false, turnPending: false, gameplayRequest: null, pendingPowerAction: null,
        powerPrompt: swap && state.powerPrompt ? { ...state.powerPrompt, stage: 'awaitingSwap' } : state.powerPrompt,
        powerPeekTargets: swap ? [] : state.powerPeekTargets };
    }
    case 'commandRejected': {
      if (state.connection !== 'connected') return state;
      const stale = action.error.code === 'INVALID_NAME' && state.joinPending
        && state.submittedNameRevision !== state.nameRevision;
      return { ...state, gameplayRequest: null, pendingPowerAction: null, joinPending: false, readyPending: false, turnPending: false,
        error: stale ? state.error : action.error };
    }
  }
}
