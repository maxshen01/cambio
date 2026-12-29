// Declarations publish only the caller's identity, even during a private gift choice.
import test from 'node:test';
import { matchRoom, sendMatchAction, matchTarget, expectPublic, expectMatchError } from '../helpers/matchRoom.js';

test('only a valid seated call broadcasts once, without revealing cards or advancing', async t => {
  const room = await matchRoom(t);
  await expectMatchError(room, 4, 'callCambio', {}, 'NOT_IN_ROOM');
  await expectMatchError(room, 1, 'callCambio', {}, 'NOT_YOUR_TURN');
  await expectMatchError(room, 0, 'callCambio', { playerId: room.clients[1].id }, 'INVALID_GAMEPLAY_PAYLOAD');
  await sendMatchAction(room, 0, 'callCambio', {});
  expectPublic(room, [{ event: 'cambioCalled', payload: { playerId: room.clients[0].id } }]);
  await expectMatchError(room, 0, 'callCambio', {}, 'CAMBIO_ALREADY_CALLED');
});

test('neither an off-turn giver nor the player waiting for their gift can call', async t => {
  const room = await matchRoom(t);
  await sendMatchAction(room, 1, 'attemptMatch', matchTarget(room, 0));
  await expectMatchError(room, 0, 'callCambio', {}, 'MATCH_RESOLVING');
  await expectMatchError(room, 1, 'callCambio', {}, 'NOT_YOUR_TURN');
});
