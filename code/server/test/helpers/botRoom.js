// Observe automatic readiness through a seated human, including simultaneous replies.
import { startBots } from '../../src/bots/botManager.js';
import { connectBot } from '../../src/bots/bot.js';
import { createMemory } from '../../src/bots/memory.js';
import { createPlaytestDeckPreparer } from '../../src/dev/playtestDeck.js';
import { accepted, nextEvent } from './socket.js';
import { harness, join } from './room.js';

// Two independent bot perspectives on the same deal. Seat two takes the first turn.
export async function memoryRoom(t) {
  const room = await harness(t, undefined, {
    random: () => 0.25, prepareDeck: createPlaytestDeckPreparer('7_of_clubs'),
  });
  const human = await room.connect();
  await join(human, 'Human');
  const bots = [];
  for (const name of ['First', 'Second']) {
    const ready = nextEvent(human, 'playerReady');
    const memory = createMemory(() => 0);
    const socket = connectBot(`http://127.0.0.1:${room.port}`, name, memory);
    t.after(() => socket.disconnect());
    await ready;
    bots.push({ socket, memory });
  }
  const guest = await room.connect();
  await join(guest, 'Guest', [human]);
  await accepted(guest, 'ready', {});
  const deals = bots.map(bot => nextEvent(bot.socket, 'dealComplete'));
  await accepted(human, 'ready', {});
  const [firstDeal, secondDeal] = await Promise.all(deals);
  return { ...room, human, guest, bots, firstDeal, secondDeal };
}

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
