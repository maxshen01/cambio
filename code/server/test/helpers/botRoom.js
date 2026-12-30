// Observe automatic readiness through a seated human, including simultaneous replies.
import { startBots } from '../../src/bots/botManager.js';
import { connectBot } from '../../src/bots/bot.js';
import { createMemory } from '../../src/bots/memory.js';
import { createPlaytestDeckPreparer } from '../../src/dev/playtestDeck.js';
import { accepted, nextEvent } from './socket.js';
import { harness, join } from './room.js';

// Freeze automatic decisions by default so memory scenarios can drive each action.
export async function memoryRoom(t, { schedule = () => () => {}, options } = {}) {
  const room = await harness(t, undefined, {
    random: () => 0.25, prepareDeck: createPlaytestDeckPreparer('7_of_clubs'),
    ...options,
  });
  const human = await room.connect();
  await join(human, 'Human');
  const bots = [];
  for (const name of ['First', 'Second']) {
    const ready = nextEvent(human, 'playerReady');
    const memory = createMemory(() => 0);
    const socket = connectBot(`http://127.0.0.1:${room.port}`, name, memory, schedule);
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

// Give the first bot a known nine, and both bots a low second opening face.
// Only the decision clock is manual. All game events use the real server.
export async function turnRoom(t, draws) {
  const pending = new Map();
  function schedule(run, delay) {
    pending.set(run, delay);
    return () => pending.delete(run);
  }
  function prepareDeck(cards) {
    const selected = new Map([[6, 9], [14, 1], [7, 2], [15, 3]]);
    draws.forEach((id, index) => selected.set(17 + index, id));
    const reserved = new Set();
    for (const [position, id] of selected) {
      const index = cards.findIndex((card, i) => card.cardId === id && !reserved.has(i));
      if (index === -1) throw new Error('Missing fixture card');
      const target = cards.length - position;
      [cards[index], cards[target]] = [cards[target], cards[index]];
      reserved.add(target);
    }
  }
  const room = await memoryRoom(t, { schedule, options: { random: () => 0, prepareDeck } });
  const { human, guest, firstDeal, bots } = room;
  const turn = nextEvent(human, 'turnChanged');
  for (const player of [human, guest]) await accepted(player, 'ready', { dealId: firstDeal.dealId });
  await turn;
  const drawn = nextEvent(human, 'cardDrawn');
  await accepted(human, 'drawCard', { source: 'deck' });
  const start = nextEvent(bots[0].socket, 'turnChanged');
  await accepted(human, (await drawn).availablePower ? 'skipPower' : 'discardDrawnCard', {});
  await start;
  return { ...room, pending };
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
