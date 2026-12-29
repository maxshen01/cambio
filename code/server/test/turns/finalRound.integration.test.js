// The last turn publishes its card effects before grace and never names another turn holder.
import assert from 'node:assert/strict';
import test from 'node:test';
import { matchRoom, matchTarget, sendMatchAction, expectPublic, expectMatchError } from '../helpers/matchRoom.js';

for (const empty of [false, true]) {
  test(`last discard pickup publishes grace after ${empty ? 'placement' : 'replacement'}`, async t => {
    const room = await matchRoom(t);
    const { gameState: state, clients } = room;
    t.mock.method(Date, 'now', () => 5000);
    if (empty) state.finalMatchGraceMs = 2750;
    const durationMs = empty ? 2750 : 1000;
    state.phase = 'finalRound';
    state.cambioCalledBy = clients[1].id;
    state.players[1].calledCambio = true;
    const player = state.players[0];
    if (empty) state.deck.cards.push(...player.hand.splice(0).map(slot => slot.card));
    const cardId = state.discardPile.cards.at(-1).cardId;
    const displaced = player.hand[0]?.card.cardId;
    await sendMatchAction(room, 0, 'drawCard', { source: 'discard' });
    const expected = [
      { event: 'cardDrawn', payload: { playerId: player.id, source: 'discard', faceUp: true,
        cardId, availablePower: null, ...(empty ? { placedHandSlotId: 1 } : {}) } },
      { event: 'discardPileUpdated', payload: { top: null } },
    ];
    if (!empty) {
      expectPublic(room, expected);
      const target = matchTarget(room, 0);
      await sendMatchAction(room, 0, 'swapDrawnCard', target);
      expected.push({ event: 'cardSwapped', payload: { kind: 'drawn', ...target } },
        { event: 'discardPileUpdated', payload: { top: { cardId: displaced } } });
    }
    expectPublic(room, [...expected, { event: 'finalMatchGraceStarted', payload: { durationMs } }]);
    assert.equal(state.finalMatchGraceDeadline, 5000 + durationMs);
    await expectMatchError(room, 1, 'drawCard', { source: 'deck' }, 'NOT_YOUR_TURN');
  });
}
