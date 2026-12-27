// Controlled power draw and actions on the shared active socket fixture.
import assert from 'node:assert/strict';
import { activeHarness } from './room.js';
import { accepted, nextEvent, recordEvents } from './socket.js';

export async function powerRoom(t, rank = 7) {
  const room = await activeHarness(t, { random: () => 0 });
  const { clients } = room;
  const observer = await room.connect();
  const state = room.gameState;
  const index = state.deck.cards.findIndex(card => card.rank === rank && card.suit === 'clubs');
  assert.ok(index >= 0, 'Missing power fixture for rank ' + rank);
  const [held] = state.deck.cards.splice(index, 1);
  state.discardPile.cards.push(state.deck.cards.pop());
  state.discardPile.topMatchStatus = 'eligible';
  state.deck.cards.push(held);
  const recipients = [...clients, observer];
  const { records, clear } = recordEvents(t, recipients);
  const drain = (sender = clients[0]) => room.drain(sender);
  async function draw() {
    const events = clients.map(client => nextEvent(client, 'cardDrawn'));
    await accepted(clients[0], 'drawCard', { source: 'deck' });
    await Promise.all(events);
    await drain();
    clear();
  }
  async function activate() {
    const events = clients.map(client => nextEvent(client, 'powerActivated'));
    await accepted(clients[0], 'usePower', {});
    await Promise.all(events);
    await drain();
  }
  return { ...room, clients, observer, recipients, records, clear, drain, draw, activate, held };
}
