// Representative IT-06–IT-08 wire ordering, privacy, allowances, and settlement.
import assert from 'node:assert/strict';
import test from 'node:test';
import { accepted, rejectedCommand } from '../helpers/socket.js';
import { matchRoom, matchTarget, putMatchCard, resizeMatchHand, sendMatchAction, expectPublic, expectMatchError } from '../helpers/matchRoom.js';
import { powerRoom } from '../helpers/powerRoom.js';
import { allCards } from '../helpers/activeGame.js';

function decision(room, matcher, owner, outcome, giftRequired = false) {
  const target = matchTarget(room, owner).target;
  const card = room.gameState.players[owner].hand.find(slot => slot.handSlotId === 1).card;
  return [
    { event: 'flipCard', payload: { ...target, faceUp: true, cardId: card.cardId } },
    { event: 'matchResult', payload: { target, whoFlipped: room.clients[matcher].id, outcome, giftRequired,
      ...(outcome === 'won' ? { discardTop: { cardId: card.cardId } } : {}) } },
  ];
}

function penalty(room, player, handSlotId) {
  const target = matchTarget(room, player, handSlotId).target;
  return { event: 'penaltyCardDrawn', payload: { target, card: { ...target, faceUp: false } } };
}

test('a final self-match followed by a discard pickup restores one card and passes the turn', async t => {
  const room = await matchRoom(t);
  const state = room.gameState;
  const [player, next] = state.players;
  state.deck.cards.unshift(...player.hand.splice(1).map(slot => slot.card));
  const card = player.hand[0].card;
  const older = state.discardPile.cards.at(-1);
  await sendMatchAction(room, 0, 'attemptMatch', matchTarget(room, 0));
  assert.equal(player.hand.length, 0);
  assert.equal(state.turn, player.id);
  assert.equal(state.discardPile.cards.at(-1), card);
  room.clear();
  await sendMatchAction(room, 0, 'drawCard', { source: 'discard' });
  assert.equal(player.hand.length, 1);
  assert.equal(player.hand[0].card, card);
  assert.equal(player.hand[0].handSlotId, 1);
  assert.equal(player.drawnCard, null);
  assert.equal(player.drawnFrom, null);
  assert.equal(state.pendingPower, null);
  assert.equal(state.discardPile.cards.at(-1), older);
  assert.equal(state.discardPile.topMatchStatus, 'exposed');
  assert.deepEqual([...state.matchAttemptedBy], [player.id]);
  assert.equal(state.turn, next.id);
  assert.equal(state.turnStep, 'awaitingDraw');
  expectPublic(room, [
    { event: 'cardDrawn', payload: { playerId: player.id, source: 'discard', faceUp: true, availablePower: null, cardId: card.cardId, placedHandSlotId: 1 } },
    { event: 'discardPileUpdated', payload: { top: { cardId: older.cardId } } },
    { event: 'turnChanged', payload: { playerId: next.id } },
  ]);
  await sendMatchAction(room, 1, 'drawCard', { source: 'deck' });
  assert.ok(next.drawnCard);
});

async function freshDiscard(room) {
  const state = room.gameState;
  const index = state.deck.cards.findIndex(card => card.cardId === state.discardPile.cards.at(-1).cardId);
  assert.ok(index >= 0);
  const [card] = state.deck.cards.splice(index, 1);
  state.deck.cards.push(card);
  const owner = room.clients.findIndex(client => client.id === state.turn);
  await sendMatchAction(room, owner, 'drawCard', { source: 'deck' });
  await sendMatchAction(room, owner, 'discardDrawnCard', {});
  room.clear();
}

test('IT-06: self win, wrong penalty, and mandatory opponent gift publish ordered, face-safe effects', async t => {
  const room = await matchRoom(t);
  const state = room.gameState;
  const originals = new Set(allCards(state));
  const self = state.players[0].hand[0].card;
  let expected = decision(room, 0, 0, 'won');
  await sendMatchAction(room, 0, 'attemptMatch', matchTarget(room, 0));
  expectPublic(room, expected);
  assert.equal(state.discardPile.cards.at(-1), self);
  room.clear();
  expected = [...decision(room, 2, 2, 'wrong'), penalty(room, 2, 5)];
  await sendMatchAction(room, 2, 'attemptMatch', matchTarget(room, 2));
  expectPublic(room, expected);
  await freshDiscard(room);
  const removed = state.players[3].hand[0].card;
  expected = decision(room, 1, 3, 'won', true);
  await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 3));
  expectPublic(room, expected);
  await expectMatchError(room, 1, 'drawCard', { source: 'deck' }, 'MATCH_RESOLVING');
  await expectMatchError(room, 1, 'attemptMatch', matchTarget(room, 2), 'MATCH_NOT_AVAILABLE');
  // Another unused player can still match while this gift waits.
  room.clear();
  expected = [...decision(room, 2, 2, 'wrong'), penalty(room, 2, 6)];
  await sendMatchAction(room, 2, 'attemptMatch', matchTarget(room, 2));
  expectPublic(room, expected);
  await expectMatchError(room, 1, 'chooseCardToGive', matchTarget(room, 2), 'INVALID_GIFT_TARGET');
  await expectMatchError(room, 0, 'chooseCardToGive', matchTarget(room, 0, 2), 'GIFT_NOT_AVAILABLE');
  room.clear();
  const from = matchTarget(room, 1, 2).target;
  const to = matchTarget(room, 3).target;
  await sendMatchAction(room, 1, 'chooseCardToGive', { target: from });
  expectPublic(room, [
    { event: 'cardGiven', payload: { from, to, card: { ...to, faceUp: false } } },
    penalty(room, 3, 5),
  ]);
  assert.equal(state.pendingMatch, null);
  assert.equal(state.turn, room.clients[1].id);
  assert.equal(state.turnStep, 'awaitingDraw');
  assert.equal(state.discardPile.cards.at(-1), removed);
  assert.ok([...originals].every(card => allCards(state).includes(card)));
  assert.equal(allCards(state).length, 108);
  assert.deepEqual(new Set(allCards(state)), originals);
  await expectMatchError(room, 1, 'chooseCardToGive', { target: from }, 'GIFT_NOT_AVAILABLE');
});

for (const first of [0, 1]) {
  test(`IT-07: seat ${first + 1} wins first; a later correct flip has no effect`, async t => {
    const room = await matchRoom(t);
    const second = 1 - first;
    let expected = decision(room, first, first, 'won');
    await sendMatchAction(room, first, 'attemptMatch', matchTarget(room, first));
    expectPublic(room, expected);
    await expectMatchError(room, second, 'attemptMatch', matchTarget(room, first), 'INVALID_MATCH_TARGET');
    room.clear();
    expected = decision(room, second, second, 'sameRankNoEffect');
    await sendMatchAction(room, second, 'attemptMatch', matchTarget(room, second));
    expectPublic(room, expected);
    assert.equal(allCards(room.gameState).length, 108);
    await expectMatchError(room, second, 'attemptMatch', matchTarget(room, 2), 'MATCH_NOT_AVAILABLE');
  });
}

test('IT-08: rejections preserve allowances, accepted retries fail, and an identical-face discard resets them', async t => {
  const room = await matchRoom(t);
  await expectMatchError(room, 4, 'attemptMatch', matchTarget(room, 0), 'NOT_IN_ROOM');
  await expectMatchError(room, 4, 'chooseCardToGive', matchTarget(room, 0), 'NOT_IN_ROOM');
  await expectMatchError(room, 0, 'attemptMatch', matchTarget(room, 0, 8), 'INVALID_MATCH_TARGET');
  await sendMatchAction(room, 0, 'attemptMatch', matchTarget(room, 2));
  for (const owner of [0, 2]) await expectMatchError(room, 0, 'attemptMatch', matchTarget(room, owner), 'MATCH_NOT_AVAILABLE');
  const topId = room.gameState.discardPile.cards.at(-1).cardId;
  await freshDiscard(room);
  assert.equal(room.gameState.discardPile.cards.at(-1).cardId, topId);
  assert.deepEqual(room.gameState.matchAttemptedBy, new Set());
  const expected = decision(room, 0, 0, 'won');
  await sendMatchAction(room, 0, 'attemptMatch', matchTarget(room, 0));
  expectPublic(room, expected);
});

test('discard-draw updates preserve allowances; exposed older tops yield ineligible without penalties', async t => {
  const room = await matchRoom(t);
  const state = room.gameState;
  const index = state.deck.cards.findIndex(card => card.rank === 4);
  state.discardPile.cards.unshift(...state.deck.cards.splice(index, 1));
  await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 2));
  room.clear();
  await sendMatchAction(room, 0, 'drawCard', { source: 'discard' });
  assert.deepEqual(room.records[0].map(item => item.event), ['cardDrawn', 'discardPileUpdated']);
  await expectMatchError(room, 1, 'attemptMatch', matchTarget(room, 1), 'MATCH_NOT_AVAILABLE');
  room.clear();
  const expected = decision(room, 3, 3, 'ineligible');
  await sendMatchAction(room, 3, 'attemptMatch', matchTarget(room, 3));
  expectPublic(room, expected);
  assert.equal(state.players[0].drawnFrom, 'discard');
  await expectMatchError(room, 3, 'attemptMatch', matchTarget(room, 2), 'MATCH_NOT_AVAILABLE');
});

test('matching is allowed during a power offer and blocked throughout activated king resolution', async t => {
  const room = await powerRoom(t, 13);
  await room.draw();
  await expectMatchError(room, 0, 'attemptMatch', matchTarget(room, 1), 'MATCH_NOT_AVAILABLE');
  room.clear();
  await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 1));
  assert.deepEqual(room.records[0].slice(0, 2).map(item => item.event), ['flipCard', 'matchResult']);
  await room.activate();
  await expectMatchError(room, 2, 'attemptMatch', matchTarget(room, 2), 'MATCH_NOT_AVAILABLE');
  await sendMatchAction(room, 0, 'choosePowerTargets', { peekTargets: [matchTarget(room, 0).target, matchTarget(room, 1).target] });
  await expectMatchError(room, 2, 'attemptMatch', matchTarget(room, 2), 'MATCH_NOT_AVAILABLE');
  await accepted(room.clients[0], 'finishPowerPeek', {}, 'awaitingSwap');
  await expectMatchError(room, 2, 'attemptMatch', matchTarget(room, 2), 'MATCH_NOT_AVAILABLE');
});

for (const gift of [false, true]) {
  test(`${gift ? 'gift settlement' : 'wrong penalty'} sends an eighth-card warning only to the recipient`, async t => {
    const room = await matchRoom(t);
    const state = room.gameState;
    const recipient = gift ? 3 : 0;
    resizeMatchHand(state, recipient, 7);
    putMatchCard(state, recipient, 1, gift ? 5 : 6);
    if (gift) {
      await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, recipient));
      room.clear();
      await sendMatchAction(room, 1, 'chooseCardToGive', matchTarget(room, 1));
    } else await sendMatchAction(room, 0, 'attemptMatch', matchTarget(room, 0));
    room.records.forEach((record, index) => {
      const events = gift ? ['cardGiven', 'penaltyCardDrawn'] : ['flipCard', 'matchResult', 'penaltyCardDrawn'];
      assert.deepEqual(record.map(item => item.event), index === 4 ? [] : [...events, ...(index === recipient ? ['handLimitWarning'] : [])]);
      if (index === recipient) assert.deepEqual(record.at(-1).payload, { cardCount: 8, maxCards: 8 });
    });
    assert.equal(state.players[recipient].hand.length, 8);
  });
}

test('an empty-handed opponent matcher receives no gift prompt and immediately penalizes the recipient', async t => {
  const room = await matchRoom(t);
  resizeMatchHand(room.gameState, 1, 0);
  const expected = [...decision(room, 1, 3, 'won'), penalty(room, 3, 1)];
  await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 3));
  expectPublic(room, expected);
  assert.equal(room.gameState.pendingMatch, null);
});

test('same-socket match, gift, and duplicate gift requests are processed in order', async t => {
  const room = await matchRoom(t);
  const from = matchTarget(room, 1).target;
  const to = matchTarget(room, 3).target;
  const expected = [
    ...decision(room, 1, 3, 'won', true),
    { event: 'cardGiven', payload: { from, to, card: { ...to, faceUp: false } } },
    penalty(room, 3, 5),
  ];
  const sender = room.clients[1];
  const order = [];
  const record = event => order.push(event);
  sender.onAny(record);
  t.after(() => sender.offAny(record));
  sender.emit('attemptMatch', { target: to }, result => order.push(result));
  sender.emit('chooseCardToGive', { target: from }, result => order.push(result));
  await rejectedCommand(sender, 'chooseCardToGive', { target: from }, 'GIFT_NOT_AVAILABLE');
  assert.deepEqual(order, [
    'flipCard', 'matchResult', { ok: true },
    'cardGiven', 'penaltyCardDrawn', { ok: true },
  ]);
  await room.drain(sender);
  expectPublic(room, expected);
  assert.equal(room.gameState.pendingMatch, null);
});

test('matching and gift settlement preserve a pending private deck draw and resume its resolution', async t => {
  const room = await matchRoom(t);
  const state = room.gameState;
  await sendMatchAction(room, 0, 'drawCard', { source: 'deck' });
  const held = state.players[0].drawnCard;
  const before = structuredClone(state.players[0]);
  room.clear();
  await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 3));
  await expectMatchError(room, 0, 'swapDrawnCard', matchTarget(room, 0), 'MATCH_RESOLVING');
  room.clear();
  await sendMatchAction(room, 1, 'chooseCardToGive', matchTarget(room, 1));
  assert.deepEqual(state.players[0], before);
  assert.equal(state.players[0].drawnCard, held);
  assert.equal(state.turn, room.clients[0].id);
  assert.equal(state.turnStep, 'awaitingDrawnCardResolution');
  room.records.forEach((record, index) => assert.deepEqual(record.map(item => item.event), index === 4 ? [] : ['cardGiven', 'penaltyCardDrawn']));
  room.clear();
  await sendMatchAction(room, 0, 'swapDrawnCard', matchTarget(room, 0));
  room.records.forEach((record, index) => assert.deepEqual(record.map(item => item.event), index === 4 ? [] : ['cardSwapped', 'discardPileUpdated', 'turnChanged']));
  assert.equal(state.turn, room.clients[1].id);
});
