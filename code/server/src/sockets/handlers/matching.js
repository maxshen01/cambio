// Publishes ordered, face-safe matching effects through the shared error/recovery boundary.
import { attemptMatch, chooseCardToGive } from '../../game/matchSettlement.js';
import { PLAYER_ROOM } from '../rooms.js';
import { createCommandBoundary } from '../boundary.js';
import { logSocket } from '../log.js';

/** Register matching and mandatory gifts; observers receive only their own rejections.
 * @param {import('../types.js').GameServer} io
 * @param {import('../types.js').GameSocket} socket
 * @param {import('../../game/types.js').GameState} state
 * @param {import('../types.js').GameBoundary} run
 * @param {() => void} finishIfReady
 * @param {() => number} [random]
 */
export function registerMatching(io, socket, state, run, finishIfReady, random = Math.random) {
  const command = createCommandBoundary(run, socket);
  socket.on('attemptMatch', (payload, ack) => command('attemptMatch', ack, () => {
    const action = attemptMatch(state, socket.id, payload, random);
    io.to(PLAYER_ROOM).emit('flipCard', action.flip);
    io.to(PLAYER_ROOM).emit('matchResult', action.result);
    if (action.penalty) publishPenalty(action.penalty);
    logSocket('info', socket.id, 'attemptMatch', 'accepted', {
      outcome: action.result.outcome, giftRequired: action.result.giftRequired,
    });
    if (action.recovery) {
      recover(action.recovery);
      return null;
    }
    return { ok: true };
  }));

  socket.on('chooseCardToGive', (payload, ack) => command('chooseCardToGive', ack, () => {
    const action = chooseCardToGive(state, socket.id, payload, random);
    if (action.kind !== 'settled') {
      recover(action);
      return null;
    }
    io.to(PLAYER_ROOM).emit('cardGiven', {
      from: action.from, to: action.to, card: { ...action.to, faceUp: false },
    });
    publishPenalty(action.penalty);
    finishIfReady();
    logSocket('info', socket.id, 'chooseCardToGive', 'accepted');
    return { ok: true };
  }));

  /** Gift and penalty faces are omitted even for the sender and recipient.
   * @param {import('../../game/matchSettlement.js').PenaltyEffect} effect
   */
  function publishPenalty(effect) {
    io.to(PLAYER_ROOM).emit('penaltyCardDrawn', {
      target: effect.target, card: { ...effect.target, faceUp: false },
    });
    if (effect.handLimitWarning) {
      io.sockets.sockets.get(effect.target.playerId)?.emit('handLimitWarning', { cardCount: 8, maxCards: 8 });
    }
  }

  /** Overflow uses the same ordered departure/abort path as a real disconnection.
   * Throwing an unavailable penalty invokes the boundary's logged SERVER_ERROR abort.
   * @param {import('../../game/handAdditions.js').AdditionFailure} failure
   */
  function recover(failure) {
    if (failure.kind === 'penaltyUnavailable') throw new Error('Mandatory match penalty unavailable');
    const affected = io.sockets.sockets.get(failure.playerId);
    if (!affected) throw new Error('Overflow player socket missing');
    logSocket('warn', socket.id, 'matching', 'overflow', { playerId: failure.playerId });
    affected.disconnect(true);
  }
}
