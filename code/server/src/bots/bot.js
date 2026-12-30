// One development player using only the ordinary public socket protocol.
import { io } from 'socket.io-client';
import { createMemory } from './memory.js';
import { logSocket, logUnexpectedSocketError } from '../sockets/log.js';

/** @typedef {import('../../../shared/protocol.js').ServerEvents} ServerEvents */
/** @typedef {import('../../../shared/protocol.js').ClientEvents} ClientEvents */

/** Join and confirm the two separate readiness stages.
 * @param {string} url
 * @param {string} displayName
 * @param {ReturnType<typeof createMemory>} [memory]
 */
export function connectBot(url, displayName, memory = createMemory()) {
  /** @type {import('socket.io-client').Socket<ServerEvents, ClientEvents>} */
  const socket = io(url, { autoConnect: false, reconnection: false, forceNew: true });
  /** @type {string | undefined} */
  let playerId;
  let memorizing = false;

  /** @param {number} [dealId] */
  function ready(dealId) {
    if (!playerId || !socket.connected) return;
    socket.emit('ready', dealId === undefined ? {} : { dealId }, reply => {
      if (!reply.ok) {
        logSocket('warn', socket.id ?? 'bot', 'ready', 'rejected', { code: reply.error.code });
      }
    });
  }

  socket.on('connect', () => {
    socket.emit('joinRoom', { displayName }, reply => {
      if (!reply.ok) {
        logSocket('warn', socket.id ?? 'bot', 'joinRoom', 'rejected', { code: reply.error.code });
        socket.disconnect();
        return;
      }
      playerId = reply.playerId;
      ready();
    });
  });
  socket.on('connect_error', error => {
    logUnexpectedSocketError('bot', 'connect_error', error);
    socket.disconnect();
  });
  socket.on('dealComplete', ({ dealId, cards }) => {
    memory.deal(cards);
    memorizing = true;
    ready(dealId);
  });
  socket.on('turnChanged', () => {
    memorizing = false;
    memory.clearDraw();
  });
  socket.on('finalMatchGraceStarted', memory.clearDraw);
  socket.on('cardDrawn', memory.draw);
  socket.on('discardPileUpdated', memory.updateDiscard);
  socket.on('cardSwapped', memory.swap);
  socket.on('powerActivated', memory.activatePower);
  socket.on('powerPeekResult', ({ targets }) => targets.forEach(memory.reveal));
  socket.on('flipCard', memory.reveal);
  socket.on('matchResult', memory.match);
  socket.on('cardGiven', memory.give);
  socket.on('penaltyCardDrawn', ({ target }) => memory.addPenalty(target));
  socket.on('roundOver', memory.reset);
  socket.on('disconnect', memory.reset);

  // A departure during memorization cancels the deal and clears all ready marks.
  socket.on('playerDisconnected', () => {
    if (!memorizing) return;
    memory.reset();
    memorizing = false;
    ready();
  });
  socket.on('gameAborted', () => {
    memory.reset();
    memorizing = false;
    ready();
  });
  return socket.connect();
}
