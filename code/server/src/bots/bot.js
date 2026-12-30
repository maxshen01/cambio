// One development player using only the ordinary public socket protocol.
import { io } from 'socket.io-client';
import { createMemory } from './memory.js';
import { TURN_DELAY } from './config.js';
import { chooseDraw } from './decisions/draw.js';
import { chooseReplacement } from './decisions/replace.js';
import { logSocket, logUnexpectedSocketError } from '../sockets/log.js';

/** @typedef {import('../../../shared/protocol.js').ServerEvents} ServerEvents */
/** @typedef {import('../../../shared/protocol.js').ClientEvents} ClientEvents */

/** @typedef {(run: () => void, delay: number) => () => void} Schedule */

/** @type {Schedule} */
function scheduleTimeout(run, delay) {
  const timer = setTimeout(run, delay);
  return () => clearTimeout(timer);
}

/** Join, confirm readiness and take ordinary turns using this seat's view.
 * @param {string} url
 * @param {string} displayName
 * @param {ReturnType<typeof createMemory>} [memory]
 * @param {Schedule} [schedule]
 */
export function connectBot(url, displayName, memory = createMemory(), schedule = scheduleTimeout) {
  /** @type {import('socket.io-client').Socket<ServerEvents, ClientEvents>} */
  const socket = io(url, { autoConnect: false, reconnection: false, forceNew: true });
  /** @type {string | undefined} */
  let playerId;
  let memorizing = false;
  /** @type {(() => void) | undefined} */
  let cancelTimer;
  /** @type {(() => void) | undefined} */
  let decision;
  /** @type {'gift' | 'penalty' | null} */
  let waitingFor = null;

  function stopTurn() {
    cancelTimer?.();
    cancelTimer = undefined;
    decision = undefined;
    waitingFor = null;
    memory.clearDraw();
  }

  function reset() {
    stopTurn();
    memory.reset();
  }

  function scheduleDecision() {
    if (!decision || waitingFor || cancelTimer) return;
    const { min, max } = TURN_DELAY;
    const delay = min + Math.floor(Math.random() * (max - min + 1));
    cancelTimer = schedule(() => {
      cancelTimer = undefined;
      if (socket.connected && !waitingFor) decision?.();
    }, delay);
  }

  /** A concurrent match can interrupt a command already on its way to the server.
   * @param {import('../../../shared/protocol.js').CommandAck} reply */
  function onCommand(reply) {
    if (reply.ok) return;
    const { code } = reply.error;
    logSocket('warn', socket.id ?? 'bot', 'botTurn', 'rejected', { code });
    if (code === 'MATCH_RESOLVING' || code === 'INVALID_TARGET') scheduleDecision();
  }

  function draw() {
    if (!playerId) return;
    const source = chooseDraw(memory.getHand(playerId), memory.discardTopId);
    socket.emit('drawCard', { source }, onCommand);
  }

  /** Re-read the hand after the delay. Matching can move or remove a target.
   * @param {import('../../../shared/protocol.js').CardDrawnNotice} card */
  function resolveDraw(card) {
    if (!playerId || !card.faceUp) return;
    const handSlotId = chooseReplacement(memory.getHand(playerId), card.cardId, card.source);
    if (handSlotId !== null) {
      socket.emit('swapDrawnCard', { target: { playerId, handSlotId } }, onCommand);
    } else if (card.availablePower) {
      socket.emit('skipPower', {}, onCommand);
    } else {
      socket.emit('discardDrawnCard', {}, onCommand);
    }
  }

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
    stopTurn();
    memory.deal(cards);
    memorizing = true;
    ready(dealId);
  });
  socket.on('turnChanged', notice => {
    memorizing = false;
    stopTurn();
    if (notice.playerId === playerId) {
      decision = draw;
      scheduleDecision();
    }
  });
  socket.on('finalMatchGraceStarted', stopTurn);
  socket.on('cardDrawn', card => {
    memory.draw(card);
    if (card.playerId !== playerId || card.placedHandSlotId !== undefined) return;
    decision = () => resolveDraw(card);
    scheduleDecision();
  });
  socket.on('discardPileUpdated', memory.updateDiscard);
  socket.on('cardSwapped', memory.swap);
  socket.on('powerActivated', memory.activatePower);
  socket.on('powerPeekResult', ({ targets }) => targets.forEach(memory.reveal));
  socket.on('flipCard', memory.reveal);
  socket.on('matchResult', result => {
    memory.match(result);
    if (!result.giftRequired) return;
    waitingFor = 'gift';
    cancelTimer?.();
    cancelTimer = undefined;
  });
  socket.on('cardGiven', gift => {
    memory.give(gift);
    waitingFor = 'penalty';
  });
  socket.on('penaltyCardDrawn', ({ target }) => {
    memory.addPenalty(target);
    if (waitingFor !== 'penalty') return;
    waitingFor = null;
    scheduleDecision();
  });
  socket.on('roundOver', reset);
  socket.on('disconnect', reset);

  // A departure during memorization cancels the deal and clears all ready marks.
  socket.on('playerDisconnected', () => {
    if (!memorizing) return;
    reset();
    memorizing = false;
    ready();
  });
  socket.on('gameAborted', () => {
    reset();
    memorizing = false;
    ready();
  });
  return socket.connect();
}
