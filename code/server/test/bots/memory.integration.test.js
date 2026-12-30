// Observe what each bot knows after real, recipient-specific server broadcasts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryRoom } from '../helpers/botRoom.js';
import { putMatchCard } from '../helpers/matchRoom.js';
import { accepted, nextEvent } from '../helpers/socket.js';

test('each bot remembers only its opening faces and forgets a cancelled deal', async t => {
  const { bots, firstDeal, secondDeal, guest, disconnect } = await memoryRoom(t);
  for (const [index, deal] of [firstDeal, secondDeal].entries()) {
    for (const card of deal.cards) {
      assert.equal(bots[index].memory.getCard(card), card.faceUp ? card.cardId : null);
    }
  }
  const cancelled = bots.map(bot => nextEvent(bot.socket, 'playerDisconnected'));
  await disconnect(guest);
  await Promise.all(cancelled);
  for (const bot of bots) assert.equal(bot.memory.getCard(firstDeal.cards[0]), undefined);
});

test('private draws and peeks stay private, public replacements are tracked until abort', async t => {
  const { bots, firstDeal, human, guest, disconnect } = await memoryRoom(t);
  const [first, second] = bots;
  const bothSee = event => Promise.all(bots.map(bot => nextEvent(bot.socket, event)));
  const turn = bothSee('turnChanged');
  for (const player of [human, guest]) await accepted(player, 'ready', { dealId: firstDeal.dealId });
  await turn;

  const draw = bothSee('cardDrawn');
  await accepted(first.socket, 'drawCard', { source: 'deck' });
  await draw;
  assert.equal(first.memory.drawnCardId, 7);
  assert.equal(second.memory.drawnCardId, null);
  const activation = bothSee('powerActivated');
  await accepted(first.socket, 'usePower', {});
  await activation;
  assert.equal(second.memory.drawnCardId, 7);
  const peekTarget = { playerId: first.socket.id, handSlotId: 1 };
  const peek = bothSee('powerPeekResult');
  await accepted(first.socket, 'choosePowerTargets', { peekTarget });
  const [privatePeek] = await peek;
  assert.equal(first.memory.getCard(peekTarget), privatePeek.targets[0].cardId);
  assert.equal(second.memory.getCard(peekTarget), null);

  const next = bothSee('turnChanged');
  await accepted(first.socket, 'finishPowerPeek', {}, 'turnComplete');
  await next;
  for (const bot of bots) {
    assert.equal(bot.memory.drawnCardId, null);
    assert.equal(bot.memory.discardTopId, 7);
  }
  const target = { playerId: second.socket.id, handSlotId: 2 };
  const replaced = bothSee('cardSwapped');
  await accepted(second.socket, 'drawCard', { source: 'discard' });
  await accepted(second.socket, 'swapDrawnCard', { target });
  await replaced;
  for (const bot of bots) assert.equal(bot.memory.getCard(target), 7);

  const aborted = bothSee('gameAborted');
  await disconnect(guest);
  await aborted;
  for (const bot of bots) {
    assert.equal(bot.memory.getCard(target), undefined);
    assert.equal(bot.memory.discardTopId, null);
  }
});

test('public flips, a winning match, a hidden gift and a penalty preserve each perspective', async t => {
  const { bots, firstDeal, human, guest, gameState } = await memoryRoom(t);
  const [first, second] = bots;
  // Only change unopened human slots, preserving both bot views.
  const winner = putMatchCard(gameState, 0, 1, 7, 'hearts');
  const miss = putMatchCard(gameState, 3, 1, 4);
  const bothSee = event => Promise.all(bots.map(bot => nextEvent(bot.socket, event)));
  const turn = bothSee('turnChanged');
  for (const player of [human, guest]) await accepted(player, 'ready', { dealId: firstDeal.dealId });
  await turn;
  await accepted(first.socket, 'drawCard', { source: 'deck' });
  await accepted(first.socket, 'skipPower', {});

  const wrong = { playerId: guest.id, handSlotId: 1 };
  const failed = bothSee('penaltyCardDrawn');
  await accepted(guest, 'attemptMatch', { target: wrong });
  const [penalty] = await failed;
  for (const bot of bots) {
    assert.equal(bot.memory.getCard(wrong), miss.cardId);
    assert.equal(bot.memory.getCard(penalty.target), null);
  }

  const target = { playerId: human.id, handSlotId: 1 };
  const matched = bothSee('matchResult');
  await accepted(first.socket, 'attemptMatch', { target });
  await matched;
  for (const bot of bots) {
    assert.equal(bot.memory.getCard(target), undefined);
    assert.equal(bot.memory.discardTopId, winner.cardId);
  }
  const from = { playerId: first.socket.id, handSlotId: 2 };
  const known = firstDeal.cards.find(card => card.playerId === from.playerId && card.handSlotId === 2);
  const given = bothSee('cardGiven');
  await accepted(first.socket, 'chooseCardToGive', { target: from });
  const [gift] = await given;
  assert.equal(first.memory.getCard(gift.to), known.cardId);
  assert.equal(second.memory.getCard(gift.to), null);
  for (const bot of bots) assert.equal(bot.memory.getCard(from), undefined);
});
