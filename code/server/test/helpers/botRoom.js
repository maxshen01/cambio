// Observe automatic readiness through a seated human, including simultaneous replies.
import { startBots } from '../../src/bots/botManager.js';
import { harness, join } from './room.js';

export function waitForReadyPlayers(observer, count, { afterDeal = false } = {}) {
  const ids = new Set();
  if (!count) return Promise.resolve(ids);
  return new Promise((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);
      observer.off('dealComplete', start);
      observer.off('playerReady', onReady);
    }
    function start() {
      observer.on('playerReady', onReady);
    }
    function onReady({ playerId }) {
      ids.add(playerId);
      if (ids.size === count) {
        cleanup();
        resolve(ids);
      }
    }
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Only ${ids.size} of ${count} players readied`));
    }, 1500);
    if (afterDeal) observer.once('dealComplete', start);
    else start();
  });
}

export async function botRoom(t, count) {
  const room = await harness(t);
  const human = await room.connect();
  await join(human, 'Human');
  let players = [];
  const onJoin = view => { players = view.players; };
  human.on('playerJoined', onJoin);
  const ready = waitForReadyPlayers(human, count);
  t.after(startBots(room.port, count));
  const botIds = await ready;
  human.off('playerJoined', onJoin);
  return { ...room, human, botIds, bots: players.filter(player => player.playerId !== human.id) };
}
