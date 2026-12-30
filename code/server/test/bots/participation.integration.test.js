// Exercise setup from human seats, without controlling individual bots.
import assert from 'node:assert/strict';
import test from 'node:test';
import { botRoom, waitForReadyPlayers } from '../helpers/botRoom.js';
import { join } from '../helpers/room.js';
import { accepted, nextEvent, recordEvents } from '../helpers/socket.js';

for (const count of [0, 1, 2, 3]) {
  test(`BOT_COUNT=${count} allows a full table to start after all humans confirm`, async t => {
    const { human, bots, botIds, connect, drain } = await botRoom(t, count);
    assert.equal(bots.length, count);
    assert.equal(new Set(bots.map(bot => bot.displayName)).size, count);
    assert.equal(new Set(bots.map(bot => bot.seatId)).size, count);
    assert.deepEqual(botIds, new Set(bots.map(bot => bot.playerId)));

    const humans = [human];
    while (humans.length < 4 - count) {
      const guest = await connect();
      await join(guest, `Guest ${humans.length}`, humans);
      humans.push(guest);
    }
    const { records: [events] } = recordEvents(t, [human]);
    const deal = nextEvent(human, 'dealComplete');
    const confirmations = waitForReadyPlayers(human, count, { afterDeal: true });
    for (const player of humans) await accepted(player, 'ready', {});
    const { dealId, cards } = await deal;
    assert.deepEqual(await confirmations, botIds);
    assert.equal(cards.length, 16);
    assert.deepEqual(cards.filter(card => 'cardId' in card).map(card => card.playerId), [human.id, human.id]);
    for (const player of humans.slice(1)) await accepted(player, 'ready', { dealId });
    await drain(human);
    assert.ok(!events.some(({ event }) => event === 'turnChanged'));
    const turn = nextEvent(human, 'turnChanged');
    await accepted(human, 'ready', { dealId });
    const seats = new Set([...botIds, ...humans.map(player => player.id)]);
    assert.ok(seats.has((await turn).playerId));
  });
}

for (const phase of ['memorization', 'active play']) {
  test(`bots ready for a fresh deal after a human leaves during ${phase}`, async t => {
    const { human, botIds, connect, disconnect } = await botRoom(t, 2);
    const guest = await connect();
    await join(guest, 'Guest', [human]);
    const deal = nextEvent(human, 'dealComplete');
    const confirmations = waitForReadyPlayers(human, 2, { afterDeal: true });
    await accepted(guest, 'ready', {});
    await accepted(human, 'ready', {});
    const { dealId } = await deal;
    assert.deepEqual(await confirmations, botIds);
    if (phase === 'active play') {
      const turn = nextEvent(human, 'turnChanged');
      await accepted(guest, 'ready', { dealId });
      await accepted(human, 'ready', { dealId });
      await turn;
    }

    const ready = waitForReadyPlayers(human, 2);
    await disconnect(guest);
    assert.deepEqual(await ready, botIds);
    const replacement = await connect();
    await join(replacement, 'Replacement', [human]);
    const freshDeal = nextEvent(human, 'dealComplete');
    await accepted(replacement, 'ready', {});
    await accepted(human, 'ready', {});
    const fresh = await freshDeal;
    assert.ok(fresh.dealId > dealId);
    const turn = nextEvent(human, 'turnChanged');
    await accepted(human, 'ready', { dealId: fresh.dealId });
    await accepted(replacement, 'ready', { dealId: fresh.dealId });
    await turn;
  });
}
