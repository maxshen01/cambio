// Own one set of listeners and timers for the lifetime of each socket subscription.
import { useEffect } from 'react';
import { cancelAcknowledgement } from './sessionControl.js';
import { clearMatchTimers, createGameEventHandlers } from './gameEventHandlers.js';

/** @typedef {import('./sessionControl.js').GameSocket} GameSocket */
/** @typedef {import('./gameEventHandlers.js').Subscription} Subscription */

/** Subscribe once per socket; cleanup invalidates callbacks without closing the tab's socket.
 * @param {import('./sessionControl.js').GameSocket} socket
 * @param {import('./sessionControl.js').ClientDispatch} dispatch
 * @param {import('./sessionControl.js').SessionRef} session
 */
export function useGameSocketEvents(socket, dispatch, session) {
  useEffect(() => {
    const subscription = initializeSubscription(socket, dispatch, session.current);
    const handlers = createGameEventHandlers(subscription);
    const unsubscribe = registerListeners(socket, handlers);
    connectSocket(socket, subscription.guard, handlers.connect);

    return () => {
      cleanupSubscription(subscription);
      unsubscribe();
    };
  }, [socket, dispatch, session]);
}

/** @param {GameSocket} socket
 * @param {Subscription['dispatch']} dispatch
 * @param {Subscription['guard']} guard
 * @returns {Subscription}
 */
function initializeSubscription(socket, dispatch, guard) {
  if (guard.socket && guard.socket !== socket) {
    guard.lost = false;
    guard.connecting = false;
    dispatch({ type: 'sessionReplaced', connected: socket.connected });
  }
  guard.active = true;
  guard.socket = socket;
  return { guard, dispatch, generation: ++guard.generation, matchTimers: new Map() };
}

/** Retain the exact callbacks passed to Socket.IO for removal on cleanup.
 * @param {GameSocket} socket
 * @param {ReturnType<typeof createGameEventHandlers>} handlers
 */
function registerListeners(socket, handlers) {
  const events = /** @type {(keyof typeof handlers)[]} */ (Object.keys(handlers));
  for (const event of events) socket.on(event, handlers[event]);
  return () => {
    for (const event of events) socket.off(event, handlers[event]);
  };
}

/** @param {GameSocket} socket
 * @param {Subscription['guard']} guard
 * @param {() => void} onConnect
 */
function connectSocket(socket, guard, onConnect) {
  if (socket.connected) onConnect();
  else if (!guard.lost && !guard.connecting) {
    guard.connecting = true;
    socket.connect();
  }
}

/** @param {Subscription} subscription */
function cleanupSubscription(subscription) {
  const { guard, dispatch } = subscription;
  guard.active = false;
  clearMatchTimers(subscription);
  cancelAcknowledgement(guard);
  const { state } = guard;
  if (state.finalMatchGrace || state.matchFlips.length || state.pendingMatch || state.pendingRequest
    || state.matchFeedback || state.handLimitWarning || state.matchAttempted) {
    dispatch({ type: 'matchingSessionEnded' });
  }
  ++guard.generation;
}
