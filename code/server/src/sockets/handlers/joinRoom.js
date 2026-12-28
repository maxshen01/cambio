// Adapts join requests to synchronous rules and public lobby broadcasts.
import { createCommandBoundary } from '../boundary.js';
import { joinPlayer } from '../../game/lobby.js';
import { toLobbyView } from '../../game/views/lobbyView.js';
import { logSocket } from '../log.js';
import { PLAYER_ROOM } from '../rooms.js';

/** Publish membership before returning the joining player's private identity.
 * @param {import('../types.js').GameServer} io
 * @param {import('../types.js').GameSocket} socket
 * @param {import('../../game/types.js').GameState} gameState
 * @param {import('../types.js').GameBoundary} run
 */
export function registerJoinRoom(io, socket, gameState, run) {
  const command = createCommandBoundary(run, socket);
  socket.on('joinRoom', (payload, ack) => command('joinRoom', ack, () => {
    const player = joinPlayer(gameState, { id: socket.id, displayName: payload?.displayName });
    socket.join(PLAYER_ROOM);
    logSocket('info', socket.id, 'joinRoom', 'accepted', {
      seatId: player.seatId, lobbySize: gameState.players.length,
    });
    io.to(PLAYER_ROOM).emit('playerJoined', toLobbyView(gameState));
    logSocket('info', socket.id, 'playerJoined', 'broadcast', { room: PLAYER_ROOM });
    return { ok: true, playerId: player.id, seatId: player.seatId };
  }));
}
