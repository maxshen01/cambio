// Mutable connection guards and request locks; these must update before a React render.
/** @typedef {import('socket.io-client').Socket<import('../../../shared/protocol.js').ServerEvents, import('../../../shared/protocol.js').ClientEvents>} GameSocket */
/** @typedef {import('react').Dispatch<import('./gameClientState.js').GameClientAction>} ClientDispatch */
/** @typedef {{ generation: number, active: boolean, lost: boolean, connecting: boolean,
 * pending: { timer: ReturnType<typeof setTimeout> } | null,
 * state: import('./gameClientState.js').GameClientState, socket: GameSocket | null }} SessionControl */
/** @typedef {import('react').RefObject<SessionControl>} SessionRef */

/** The composition hook retains one control object for its entire mounted session.
 * @param {import('./gameClientState.js').GameClientState} state
 * @returns {SessionControl}
 */
export function createSessionControl(state) {
  return { state, socket: null, generation: 0, active: false, lost: false, connecting: false,
    pending: null };
}

/** Confirmations, rejections, and resets release action locks, independently of connection attempts.
 * @param {SessionControl} control
 */
export function clearActionRequests(control) {
  if (control.pending) clearTimeout(control.pending.timer);
  control.pending = null;
}
