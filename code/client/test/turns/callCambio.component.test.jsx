// Drive private replies independently of public notices and pending turn work.
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useGameClient } from '../../src/game/useGameClient.js';
import { FakeSocket } from '../helpers/fakeSocket.js';
import { players, cards, powerDraw, revealPeek, peek } from '../helpers/powerClient.js';

function playing() {
  const socket = new FakeSocket();
  const { result } = renderHook(() => useGameClient(socket));
  act(() => {
    result.current.actions.joinLobby('Player 1');
    socket.receive('playerJoined', { players });
    socket.emissions[0].ack({ ok: true, playerId: 'p1', seatId: 1 });
    socket.receive('dealComplete', { dealId: 1, cards });
    socket.receive('turnChanged', { playerId: 'p1' });
  });
  return { socket, result };
}

it('locks immediately before drawing and keeps the lock until the private acknowledgement', () => {
  const { socket, result } = playing();
  const { callCambio, drawFromDeck } = result.current.actions;
  act(() => { callCambio(); callCambio(); drawFromDeck(); });
  expect(socket.emissions.slice(1)).toEqual([{ event: 'callCambio', payload: {}, ack: expect.any(Function) }]);
  act(() => socket.receive('cambioCalled', { playerId: 'p1' }));
  expect(result.current.permissions.canDraw).toBe(false);
  act(() => socket.accept());
  expect(result.current.permissions).toMatchObject({ canDraw: true, canCallCambio: false });
  act(() => socket.receive('gameAborted', { lobby: { players } }));
  expect(result.current.state.cambioCalledBy).toBeNull();
});

it('a rejected declaration keeps a private power offer and retrying during a peek preserves its face', () => {
  const { socket, result } = playing();
  act(() => socket.receive('cardDrawn', powerDraw()));
  act(() => result.current.actions.callCambio());
  act(() => socket.reject({ code: 'CAMBIO_NOT_AVAILABLE', message: 'Try again' }));
  expect(result.current.permissions).toMatchObject({ canCallCambio: true, canUsePower: true });
  expect(result.current.view.drawnCard.cardId).toBe(7);
  act(() => revealPeek(socket));
  act(() => result.current.actions.callCambio());
  expect(result.current.view.powerPeekTargets).toEqual(peek.targets);
  act(() => { socket.receive('cambioCalled', { playerId: 'p1' }); socket.accept(); });
  expect(result.current.view.powerPeekTargets).toEqual(peek.targets);
  expect(result.current.permissions.canFinishPowerPeek).toBe(true);
  act(() => socket.disconnect());
  expect(result.current.state.cambioCalledBy).toBeNull();
});

it('another player’s gift and the gap before a turn change both block calls', () => {
  const { socket, result } = playing();
  act(() => socket.receive('discardPileUpdated', { top: { cardId: 4 } }));
  expect(result.current.permissions.canCallCambio).toBe(false);
  act(() => {
    socket.receive('turnChanged', { playerId: 'p1' });
    socket.receive('matchResult', { outcome: 'won', whoFlipped: 'p2', giftRequired: true,
      target: { playerId: 'p3', handSlotId: 1 }, discardTop: { cardId: 17 } });
  });
  expect(result.current.state.pendingMatch.matcherPlayerId).toBe('p2');
  act(() => result.current.actions.callCambio());
  expect(socket.emissions).toHaveLength(1);
});
