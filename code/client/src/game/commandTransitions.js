// Apply command outcomes to client state. Socket callbacks and timers live in gameRequests.js.
import { clearDisconnectedSession } from './gameTransitions.js';
import { expireFinalMatchGrace } from './cambioTransitions.js';

/** @typedef {import('./gameClientState.js').GameClientState} GameClientState */

/** @param {GameClientState} state
 * @param {import('../../../shared/protocol.js').PlayerIdentity} identity
 * @returns {GameClientState}
 */
export function acknowledgeJoin(state, identity) {
  if (state.connection !== 'connected' || !state.joinPending) return state;
  return { ...state, joinPending: false, identity };
}

/** Only a confirmed post-peek swap can clear the retained faces and open swap selection.
 * @param {GameClientState} state
 * @param {'turnComplete' | 'awaitingSwap'} [next]
 * @returns {GameClientState}
 */
export function acknowledgeCommand(state, next) {
  const settled = { ...state, readyPending: false, pendingRequest: null };
  if (next !== 'awaitingSwap' || state.pendingRequest?.action !== 'finishPowerPeek'
    || state.powerPrompt?.stage !== 'viewingPeek') return settled;

  return {
    ...settled,
    powerPrompt: { ...state.powerPrompt, stage: 'awaitingSwap' },
    powerPeekTargets: [],
  };
}

/** An invalid-name reply for an earlier edit must not overwrite current feedback.
 * @param {GameClientState} state
 * @param {import('../../../shared/protocol.js').GameError} error
 * @returns {GameClientState}
 */
export function rejectCommand(state, error) {
  if (state.connection !== 'connected') return state;
  const staleName = error.code === 'INVALID_NAME' && state.joinPending
    && state.submittedNameRevision !== state.nameRevision;
  // The server deadline can pass before the local countdown runs out.
  const matchClosed = state.pendingRequest?.action === 'attemptMatch' && error.code === 'MATCH_NOT_AVAILABLE';

  return {
    ...(matchClosed ? expireFinalMatchGrace(state) : state),
    joinPending: false,
    readyPending: false,
    pendingRequest: null,
    error: staleName ? state.error : error,
  };
}

/** @param {GameClientState} state
 * @returns {GameClientState}
 */
export function timeOutCommand(state) {
  return {
    ...clearDisconnectedSession(state),
    error: { code: 'COMMAND_TIMEOUT', message: 'Request timed out. The outcome is unknown. Reload to rejoin.' },
  };
}
