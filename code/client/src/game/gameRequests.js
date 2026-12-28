// A single in-flight command belongs to one socket generation and one callback.
import { selectGameClient } from './gameSelectors.js';
import { getPowerDefinition } from './powerPolicy.js';
import { cancelAcknowledgement } from './sessionControl.js';
import { logClientEvent } from '../socket/log.js';

/** @typedef {import('../../../shared/protocol.js').CommandAck | import('../../../shared/protocol.js').JoinAck | import('../../../shared/protocol.js').FinishPeekAck} Reply */
/** @typedef {import('./gameClientState.js').GameplayRequest | { action: 'joinRoom' } | { action: 'ready' } | { action: 'unready' }} Request */

/** @typedef {object} PendingCommand
 * @property {import('./sessionControl.js').SessionControl} control
 * @property {import('./sessionControl.js').GameSocket} socket
 * @property {import('./sessionControl.js').ClientDispatch} dispatch
 * @property {Request['action']} event
 * @property {number} generation
 * @property {boolean} expectsSwap
 * @property {() => void} cancel
 */

/** Send only after acquiring the synchronous lock. Board events never settle a command.
 * @param {import('./sessionControl.js').SessionControl} control
 * @param {import('./sessionControl.js').GameSocket} socket
 * @param {import('./sessionControl.js').ClientDispatch} dispatch
 */
export function createCommandDispatcher(control, socket, dispatch) {
  /**
   * @param {keyof import('./gameSelectors.js').GamePermissions} permission
   * @param {Request} request
   * @param {(ack: (result: Reply) => void) => void} send
   */
  return function submit(permission, request, send) {
    if (!control.active || control.lost || control.socket !== socket || !socket.connected
      || !selectGameClient(control.state).permissions[permission]) return;

    const event = request.action;
    // An ordinary peek's discard and turn events may clear the prompt before its reply.
    const expectsSwap = event === 'finishPowerPeek'
      && Boolean(getPowerDefinition(control.state.powerPrompt?.power)?.postPeekSwap);
    /** @type {PendingCommand} */
    const pending = {
      control, socket, dispatch, event, expectsSwap,
      generation: control.generation,
      cancel: () => clearTimeout(timer),
    };
    const timer = setTimeout(handleRequestTimeout, 10_000, pending);
    control.cancelAck = pending.cancel;

    if (event === 'joinRoom') dispatch({ type: 'joinRequested' });
    else if (event === 'ready' || event === 'unready') dispatch({ type: 'readyRequested' });
    else dispatch({ type: 'gameplayRequested', request });

    logClientEvent(event, 'sent');
    send(result => handleAcknowledgement(pending, result));
  };
}

/** The cancel callback identifies this request even if the same command is sent again.
 * @param {PendingCommand} pending
 */
function isCurrentRequest({ control, socket, generation, cancel }) {
  return control.active && !control.lost && control.generation === generation
    && control.socket === socket && control.cancelAck === cancel;
}

/** The server may have committed the action. Release the seat and never retry it.
 * @param {PendingCommand} pending
 */
function handleRequestTimeout(pending) {
  if (!isCurrentRequest(pending)) return;
  const { control, socket, dispatch, event } = pending;
  cancelAcknowledgement(control);
  control.lost = true;
  dispatch({ type: 'commandTimedOut' });
  logClientEvent(event, 'timeout');
  socket.disconnect();
}

/** @param {PendingCommand} pending
 * @param {Reply} result
 */
function handleAcknowledgement(pending, result) {
  if (!isCurrentRequest(pending) || !pending.socket.connected) return;
  const { control, event, expectsSwap, dispatch } = pending;

  // A missing or incomplete reply leaves the outcome unknown until timeout.
  if (!result || typeof result.ok !== 'boolean') return;
  if (result.ok && event === 'joinRoom' && !('playerId' in result)) return;
  if (result.ok && event === 'finishPowerPeek'
    && (!('next' in result) || result.next !== (expectsSwap ? 'awaitingSwap' : 'turnComplete'))) return;
  if (!result.ok && !result.error) return;
  cancelAcknowledgement(control);
  if (!result.ok) {
    dispatch({ type: 'commandRejected', error: result.error });
    logClientEvent(event, 'rejected', { code: result.error.code });
    return;
  }
  if ('playerId' in result) {
    dispatch({ type: 'joinAcknowledged', identity: { playerId: result.playerId, seatId: result.seatId } });
  } else {
    dispatch({ type: 'commandAcknowledged', next: 'next' in result ? result.next : undefined });
  }
  logClientEvent(event, 'acknowledged');
}
