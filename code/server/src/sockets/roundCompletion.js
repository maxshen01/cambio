// One deadline per room. A gift can settle before, during or after the timer fires.
import { completeRound } from '../game/roundCompletion.js';
import { PLAYER_ROOM } from './rooms.js';

/** @typedef {(callback: () => void, delay: number) => () => void} Schedule */

/** @type {Schedule} */
function scheduleTimeout(callback, delay) {
  const timer = setTimeout(callback, Math.min(delay, 2_147_483_647));
  return () => clearTimeout(timer);
}

/** @param {import('./types.js').GameServer} io
 * @param {import('../game/types.js').GameState} state
 * @param {import('./types.js').GameBoundary} run
 * @param {Schedule} [schedule]
 */
export function createRoundCompletion(io, state, run, schedule = scheduleTimeout) {
  /** @type {(() => void) | undefined} */
  let cancelTimer;

  function cancel() {
    cancelTimer?.();
    cancelTimer = undefined;
  }

  function finishIfReady() {
    const result = completeRound(state);
    if (!result) return;
    cancel();
    io.to(PLAYER_ROOM).emit('roundOver', result);
    io.to(PLAYER_ROOM).emit('gameOver', { winners: result.winners });
  }

  function start() {
    cancel();
    const deadline = state.finalMatchGraceDeadline;
    if (deadline === null) throw new Error('Missing final matching deadline');
    const stop = schedule(() => {
      if (cancelTimer !== stop || state.finalMatchGraceDeadline !== deadline) return;
      cancelTimer = undefined;
      run({ id: 'room' }, 'finalMatchDeadline', () => {
        if (Date.now() < deadline) start();
        else finishIfReady();
      });
    }, Math.max(0, deadline - Date.now()));
    cancelTimer = stop;
  }

  return { start, finishIfReady, cancel };
}
