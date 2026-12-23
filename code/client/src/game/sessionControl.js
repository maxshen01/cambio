// Connection guards, synchronous client state and acknowledgement timer cleanup.
/** @typedef {import('socket.io-client').Socket<import('../../../shared/protocol.js').ServerEvents, import('../../../shared/protocol.js').ClientEvents>} GameSocket */
/** @typedef {import('react').Dispatch<import('./gameClientState.js').GameClientAction>} ClientDispatch */
/** @typedef {{ generation: number, active: boolean, lost: boolean, connecting: boolean,
 * cancelAck: (() => void) | null,
 * state: import('./gameClientState.js').GameClientState, socket: GameSocket | null }} SessionControl */
/** @typedef {import('react').RefObject<SessionControl>} SessionRef */

/** The composition hook retains one control object for its entire mounted session.
 * @param {import('./gameClientState.js').GameClientState} state
 * @returns {SessionControl}
 */
export function createSessionControl(state) {
  return { state, socket: null, generation: 0, active: false, lost: false, connecting: false,
    cancelAck: null };
}

/** Invalidate late replies and stop the timer. Only client state determines eligibility.
 * @param {SessionControl} control
 */
export function cancelAcknowledgement(control) {
  control.cancelAck?.();
  control.cancelAck = null;
}
