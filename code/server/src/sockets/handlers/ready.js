// Confirms setup readiness, privately deals, and broadcasts the first active turn.
import { createCommandBoundary, requireEmptyPayload } from '../boundary.js';
import { DomainError } from '../../game/domainError.js';
import { readyPlayer, unreadyPlayer, dealIfReady, startPlayIfReady } from '../../game/setup.js';
import { toDealView } from '../../game/views/dealView.js';
import { PLAYER_ROOM } from '../rooms.js';
import { logSocket } from '../log.js';

/** A pre-deal Ready has no deal number. Memorization must echo the private deal.
 * @param {import('../../../../shared/protocol.js').ReadyRequest} payload
 * @returns {number | null}
 */
function readDealId(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !('dealId' in payload)) {
    requireEmptyPayload(payload);
    return null;
  }
  if (Object.keys(payload).length !== 1 || !Number.isSafeInteger(payload.dealId) || payload.dealId <= 0) {
    throw new DomainError('INVALID_GAMEPLAY_PAYLOAD', 'Expected a positive deal number.');
  }
  return payload.dealId;
}

/** Acknowledge readiness after any resulting deal or turn events.
 * @param {import('../types.js').GameServer} io
 * @param {import('../types.js').GameSocket} socket
 * @param {import('../../game/types.js').GameState} gameState
 * @param {import('../types.js').GameBoundary} run
 * @param {{ current: number }} deals
 * @param {() => number} [random]
 * @param {(cards: import('../../game/types.js').Card[]) => void} [prepareDeck]
 */
export function registerReady(io, socket, gameState, run, deals, random = Math.random, prepareDeck) {
  const command = createCommandBoundary(run, socket);
  for (const event of /** @type {const} */ (['ready', 'unready'])) {
    /** @type {import('../../../../shared/protocol.js').SetupEvents['ready']} */
    const handle = (payload, ack) => command(event, ack, () => {
      if (event === 'ready') {
        const received = readDealId(payload);
        const expected = gameState.phase === 'memorization' ? deals.current : null;
        if (socket.rooms.has(PLAYER_ROOM) && received !== expected) {
          throw new DomainError('READY_NOT_AVAILABLE', 'This request does not match the current deal.');
        }
      } else {
        requireEmptyPayload(payload);
      }
      const changed = (event === 'ready' ? readyPlayer : unreadyPlayer)(gameState, socket.id);
      if (!changed) {
        logSocket('info', socket.id, event, 'duplicate');
        return { ok: true };
      }
      io.to(PLAYER_ROOM).emit(event === 'ready' ? 'playerReady' : 'playerUnready', { playerId: socket.id });
      logSocket('info', socket.id, event, 'accepted', {
        readyCount: gameState.players.filter(player => player.isReady).length,
      });
      if (event === 'ready' && dealIfReady(gameState, random, prepareDeck)) {
        const dealId = ++deals.current;
        for (const player of gameState.players) {
          io.sockets.sockets.get(player.id)?.emit('dealComplete', { dealId, ...toDealView(gameState, player.id) });
        }
        logSocket('info', socket.id, 'dealComplete', 'sent', { playerCount: gameState.players.length });
      } else if (event === 'ready' && startPlayIfReady(gameState, random)) {
        io.to(PLAYER_ROOM).emit('turnChanged', { playerId: /** @type {string} */ (gameState.turn) });
        logSocket('info', socket.id, 'turnChanged', 'sent');
      }
      return { ok: true };
    });
    socket.on(event, handle);
  }
}
