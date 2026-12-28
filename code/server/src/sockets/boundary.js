// Contains synchronous faults with phase-aware recovery, without stopping the listener.
import { DomainError } from '../game/domainError.js';
import { createGameState } from '../game/state.js';
import { logSocket, logUnexpectedSocketError } from './log.js';
import { isLiveGame } from '../game/recovery.js';
import { abortGame } from './abort.js';

/**
 * One boundary per shared room suppresses re-entrant disconnect cleanup during recovery.
 * @param {import('./types.js').GameServer} io
 * @param {import('../game/types.js').GameState} gameState
 * @returns {import('./types.js').GameBoundary}
 */
export function createGameBoundary(io, gameState) {
  let recovering = false;
  return (socket, event, action, reject) => {
    if (recovering) return;
    const wasLive = isLiveGame(gameState);
    // A live departure and its abort form one cleanup operation.
    if (wasLive && event === 'disconnect') recovering = true;
    try {
      action();
    } catch (error) {
      if (error instanceof DomainError && reject) {
        const failure = { code: error.code, message: error.message };
        reject(failure);
        logSocket('warn', socket.id, event, 'rejected', { code: error.code });
        return;
      }
      recovering = true;
      logUnexpectedSocketError(socket.id, event, error);
      if (wasLive) {
        // A failing departure must never retain its already disconnected seat.
        if (event === 'disconnect') {
          const player = gameState.players.find(player => player.id === socket.id);
          if (player) player.connected = false;
        }
        abortGame(io, gameState, { reason: 'SERVER_ERROR' });
        logSocket('warn', socket.id, event, 'gameAborted');
      } else {
        // Replace every authoritative field while retaining the injected object's identity.
        Object.assign(gameState, createGameState());
        io.disconnectSockets(true);
        logSocket('warn', socket.id, event, 'roomReset');
      }
    } finally {
      recovering = false;
    }
  };
}

/** Only execute commands that can receive their own result. Actions publish their
 * events before returning success, or return null when recovery replaces completion.
 * @param {import('./types.js').GameBoundary} run
 * @param {import('./types.js').GameSocket} socket
 */
export function createCommandBoundary(run, socket) {
  /**
   * @template {{ ok: true }} Success
   * @param {keyof import('../../../shared/protocol.js').ClientEvents} event
   * @param {(result: Success | import('../../../shared/protocol.js').CommandRejection) => void} ack
   * @param {() => Success | null} action
   */
  return function command(event, ack, action) {
    if (typeof ack !== 'function') {
      logSocket('warn', socket.id, event, 'missingAcknowledgement');
      return;
    }
    run(socket, event, () => {
      const result = action();
      if (result && socket.connected) ack(result);
    }, error => ack({ ok: false, error }));
  };
}

/** Validate commands with no fields before their domain actions run. @param {unknown} payload */
export function requireEmptyPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).length) {
    throw new DomainError('INVALID_GAMEPLAY_PAYLOAD', 'This command requires an empty object.');
  }
}
