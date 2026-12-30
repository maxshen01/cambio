// Hook tests cover synchronous requests, event lifetimes, and rejected power choices.
import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useGameClient } from '../../src/game/useGameClient.js';
import { FakeSocket } from '../helpers/fakeSocket.js';
import { offerPower, activation, revealPeek, peek, powerEvents, cards, players, powerDraw } from '../helpers/powerClient.js';

function hook(localId = 'p1', power = 'selfPeek') {
  const socket = new FakeSocket();
  const rendered = renderHook(() => useGameClient(socket), { wrapper: StrictMode });
  act(() => rendered.result.current.actions.joinLobby('Player'));
  act(() => offerPower(socket, localId, power));
  return { socket, ...rendered };
}
const commands = socket => socket.emissions.filter(entry => entry.event !== 'joinRoom');

it.each(['blindSwap', 'onePeekSwap', 'twoPeekSwap'])('%s never submits a protected hand in either position', power => {
  const { socket, result } = hook('p2');
  const caller = { playerId: 'p1', handSlotId: 1 };
  const other = { playerId: 'p3', handSlotId: 1 };
  act(() => {
    socket.receive('cambioCalled', { playerId: 'p1' });
    socket.receive('discardPileUpdated', { top: { cardId: 7 } });
    socket.receive('turnChanged', { playerId: 'p2' });
    socket.receive('cardDrawn', { ...powerDraw(power), playerId: 'p2' });
    socket.receive('powerActivated', { ...activation(power), playerId: 'p2' });
  });
  if (power !== 'blindSwap') {
    const targets = [caller, other].slice(0, power === 'onePeekSwap' ? 1 : 2);
    act(() => {
      socket.receive('powerPeekResult', { targets: targets.map(ref => ({ ...ref, faceUp: true, cardId: 4 })) });
      result.current.actions.finishPowerPeek();
      socket.accept('awaitingSwap');
    });
  }
  const before = commands(socket).length;
  const { choosePowerTargets } = result.current.actions;
  act(() => {
    choosePowerTargets({ first: caller, second: other });
    choosePowerTargets({ first: other, second: caller });
  });
  expect(commands(socket)).toHaveLength(before);
  act(() => choosePowerTargets({ first: other, second: { playerId: 'p2', handSlotId: 1 } }));
  expect(commands(socket).at(-1).event).toBe(power === 'blindSwap' ? 'choosePowerTargets' : 'choosePowerSwap');
});

it.each(['onePeekSwap', 'twoPeekSwap'])('%s keeps faces hidden on an inconsistent completion reply', power => {
  const { socket, result } = hook('p1', power);
  const targets = [1, 2].slice(0, power === 'onePeekSwap' ? 1 : 2)
    .map(handSlotId => ({ playerId: 'p1', handSlotId, faceUp: true, cardId: handSlotId }));
  act(() => {
    socket.receive('powerActivated', activation(power));
    socket.receive('powerPeekResult', { targets });
    result.current.actions.finishPowerPeek();
    socket.accept('turnComplete');
  });
  expect(result.current.view.powerPeekTargets).toEqual([]);
  expect(result.current.permissions).toMatchObject({
    canFinishPowerPeek: false, canSkipPower: false, canChoosePowerSwap: false,
  });
  expect(result.current.state.pendingRequest?.action).toBe('finishPowerPeek');
});

it('blocks same-burst swap and Skip until peek completion is acknowledged', () => {
  const { socket, result } = hook('p1', 'twoPeekSwap');
  const actions = result.current.actions;
  act(() => actions.usePower());
  act(() => socket.receive('powerActivated', activation('twoPeekSwap')));
  act(() => socket.accept());
  const targets = [{ playerId: 'p1', handSlotId: 1 }, { playerId: 'p1', handSlotId: 2 }];
  act(() => {
    actions.choosePowerTargets([targets[0]]);
    actions.choosePowerTargets([targets[0], targets[0]]);
    actions.choosePowerSwap({ first: targets[0], second: { playerId: 'p2', handSlotId: 1 } });
  });
  expect(commands(socket).map(entry => entry.event)).toEqual(['usePower']);
  act(() => actions.choosePowerTargets(targets));
  act(() => socket.receive('powerPeekResult', { targets: targets.map((ref, index) => ({ ...ref, faceUp: true, cardId: index + 2 })) }));
  act(() => socket.accept());
  act(() => actions.skipPower());
  expect(commands(socket).map(entry => entry.event)).toEqual(['usePower', 'choosePowerTargets']);
  const pair = { first: { playerId: 'p2', handSlotId: 1 }, second: { playerId: 'p3', handSlotId: 1 } };
  act(() => {
    actions.finishPowerPeek(); actions.finishPowerPeek(); actions.usePower();
    actions.choosePowerSwap(pair); actions.choosePowerSwap(pair); actions.skipPower();
  });
  expect(commands(socket)).toHaveLength(3);
  const finish = socket.emissions.at(-1).ack;
  act(() => socket.accept('awaitingSwap'));
  expect(result.current.state.powerPeekTargets).toEqual([]);
  act(() => actions.choosePowerSwap(pair));
  expect(commands(socket).map(entry => entry.event)).toEqual(['usePower', 'choosePowerTargets', 'finishPowerPeek', 'choosePowerSwap']);
  act(() => finish({ ok: false, error: { code: 'POWER_NOT_AVAILABLE', message: 'Stale' } }));
  expect(result.current.state.pendingRequest.action).toBe('choosePowerSwap');
  act(() => socket.reject({ code: 'POWER_NOT_AVAILABLE', message: 'Retry' }));
  expect(result.current.state.powerPeekTargets).toEqual([]);
  expect(result.current.permissions).toMatchObject({ canChoosePowerSwap: true, canFinishPowerPeek: false });
  act(() => {
    socket.receive('disconnect', 'transport close');
    actions.choosePowerSwap(pair); actions.finishPowerPeek(); actions.skipPower();
  });
  expect(commands(socket)).toHaveLength(4);
});

it('Jack validates current pair occupancy and ownership and locks even stale action callbacks', () => {
  const { socket, result } = hook('p1', 'blindSwap');
  const actions = result.current.actions;
  act(() => actions.usePower());
  act(() => socket.receive('powerActivated', activation('blindSwap')));
  act(() => socket.accept());
  const first = { playerId: 'p2', handSlotId: 1 };
  const second = { playerId: 'p3', handSlotId: 1 };
  act(() => {
    actions.choosePowerTargets(first);
    actions.choosePowerTargets({ first, second: { ...first, handSlotId: 2 } });
    actions.choosePowerTargets({ first, second: { ...second, handSlotId: 8 } });
    actions.finishPowerPeek();
  });
  expect(commands(socket).map(e => e.event)).toEqual(['usePower']);
  act(() => {
    actions.choosePowerTargets({ first, second });
    actions.choosePowerTargets({ first, second }); actions.skipPower(); actions.replaceHandCard(1);
  });
  expect(commands(socket).map(e => e.event)).toEqual(['usePower', 'choosePowerTargets']);
  expect(commands(socket)[1].payload).toEqual({ first, second });
  act(() => socket.reject({ code: 'INVALID_POWER_TARGET', message: 'Retry' }));
  expect(result.current.permissions.canChoosePowerTargets).toBe(true);
  act(() => {
    socket.receive('disconnect', 'transport close');
    actions.choosePowerTargets({ first, second }); actions.usePower(); actions.skipPower();
  });
  expect(commands(socket)).toHaveLength(2);
});

it('activation and confirmation use one immediate lock and ignore duplicate reveals', () => {
  const { socket, result } = hook();
  const old = result.current.actions;
  act(() => {
    old.discardDrawnCard(); old.choosePowerTargets({ playerId: 'p1', handSlotId: 2 });
    old.drawFromDeck();
  });
  expect(commands(socket)).toEqual([]);
  act(() => { old.usePower(); old.usePower(); old.skipPower(); });
  expect(commands(socket)).toEqual([{ event: 'usePower', payload: {}, ack: expect.any(Function) }]);
  expect(result.current.permissions.canChoosePowerTargets).toBe(false);
  act(() => socket.receive('powerActivated', activation()));
  expect(result.current.permissions.canChoosePowerTargets).toBe(false);
  act(() => socket.accept());
  expect(result.current.permissions).toMatchObject({ canUsePower: false, canChoosePowerTargets: true, canSkipPower: true });
  act(() => {
    old.choosePowerTargets({ playerId: 'p1', handSlotId: 2 });
    socket.receive('powerActivated', activation());
    old.choosePowerTargets({ playerId: 'p1', handSlotId: 3 }); old.skipPower(); old.usePower();
  });
  expect(commands(socket).map(entry => entry.event)).toEqual(['usePower', 'choosePowerTargets']);
  expect(result.current.state.pendingRequest.action).toBe('choosePowerTargets');
  act(() => socket.receive('powerPeekResult', peek));
  act(() => socket.accept());
  expect(result.current.permissions.canFinishPowerPeek).toBe(true);
});

it('rejected activation and target submission restore their own stages and Skip remains locked', () => {
  const { socket, result } = hook();
  act(() => result.current.actions.usePower());
  act(() => socket.reject({ code: 'POWER_NOT_AVAILABLE', message: 'Retry activation' }));
  expect(result.current.permissions.canUsePower).toBe(true);
  act(() => result.current.actions.usePower());
  act(() => socket.receive('powerActivated', activation()));
  act(() => socket.accept());
  act(() => result.current.actions.choosePowerTargets({ playerId: 'p1', handSlotId: 8 }));
  expect(commands(socket)).toHaveLength(2);
  act(() => result.current.actions.choosePowerTargets({ playerId: 'p1', handSlotId: 2 }));
  act(() => socket.reject({ code: 'INVALID_POWER_TARGET', message: 'Try another card' }));
  expect(result.current.permissions).toMatchObject({ canUsePower: false, canChoosePowerTargets: true, canSkipPower: true, canReplace: false });
  act(() => { result.current.actions.skipPower(); result.current.actions.skipPower(); });
  expect(commands(socket).map(entry => entry.event)).toEqual(['usePower', 'usePower', 'choosePowerTargets', 'skipPower']);
  act(() => socket.reject({ code: 'POWER_NOT_AVAILABLE', message: 'Retry Skip' }));
  act(() => result.current.actions.skipPower());
  const old = result.current.actions;
  act(() => {
    socket.receive('discardPileUpdated', { top: { cardId: 7 } });
    old.usePower(); old.choosePowerTargets({ playerId: 'p1', handSlotId: 2 }); old.skipPower(); old.drawFromDeck();
  });
  expect(commands(socket)).toHaveLength(5);
  expect(result.current.state).toMatchObject({ drawnCard: null, powerPrompt: null, awaitingTurn: true });
});

it('keeps peek faces visible until closed, hides them while closing, restores on rejection, and erases on completion', () => {
  const { socket, result } = hook();
  act(() => revealPeek(socket));
  vi.useFakeTimers();
  try {
    act(() => vi.advanceTimersByTime(60000));
    expect(result.current.view.powerPeekTargets).toEqual(peek.targets);
  } finally { vi.useRealTimers(); }
  act(() => { result.current.actions.finishPowerPeek(); result.current.actions.finishPowerPeek(); result.current.actions.skipPower(); });
  expect(commands(socket).map(entry => entry.event)).toEqual(['finishPowerPeek']);
  expect(result.current.view.powerPeekTargets).toEqual([]);
  expect(result.current.state.drawnCard).toMatchObject({ cardId: 7, source: 'deck' });
  act(() => socket.reject({ code: 'POWER_NOT_AVAILABLE', message: 'Try closing the peek again' }));
  expect(result.current.view.powerPeekTargets).toEqual(peek.targets);
  expect(result.current.permissions.canFinishPowerPeek).toBe(true);
  act(() => result.current.actions.finishPowerPeek());
  act(() => socket.receive('discardPileUpdated', { top: { cardId: 7 } }));
  expect(result.current.state.powerPeekTargets).toEqual([]);
  expect(result.current.state.pendingRequest).toEqual({ action: 'finishPowerPeek' });
  act(() => socket.accept('turnComplete'));
  expect(result.current.state.pendingRequest).toBeNull();
  expect(result.current.permissions.canDraw).toBe(false);
});

it('gives opponents public held-card faces and facedown targets but no power commands', () => {
  const { socket, result } = hook('p2');
  act(() => revealPeek(socket, 'p2'));
  expect(result.current.state.drawnCard).toEqual({ playerId: 'p1', source: 'deck', faceUp: true, cardId: 7 });
  expect(result.current.view.powerPeekTargets).toEqual([{ playerId: 'p1', handSlotId: 2, faceUp: false }]);
  expect(result.current.state.powerPrompt).toBeNull();
  act(() => { result.current.actions.choosePowerTargets({ playerId: 'p1', handSlotId: 2 }); result.current.actions.skipPower(); result.current.actions.finishPowerPeek(); });
  expect(commands(socket)).toEqual([]);
});

it.each(['abort', 'deal', 'turn', 'loss'])('clears faces and blocks old actions/late events after %s', boundary => {
  const { socket, result } = hook();
  act(() => revealPeek(socket));
  const old = result.current.actions;
  act(() => {
    if (boundary === 'abort') socket.receive('gameAborted', { reason: 'SERVER_ERROR', lobby: { players } });
    else if (boundary === 'deal') socket.receive('dealComplete', { dealId: 2, cards });
    else if (boundary === 'turn') socket.receive('turnChanged', { playerId: 'p2' });
    else socket.disconnect();
    old.finishPowerPeek(); old.skipPower(); old.choosePowerTargets({ playerId: 'p1', handSlotId: 2 });
    revealPeek(socket);
  });
  expect(commands(socket)).toEqual([]);
  expect(result.current.state).toMatchObject({ resolvingPower: false, powerPrompt: null, powerPeekTargets: [], pendingRequest: null });
});

it('cleans all StrictMode listeners and ignores saved callbacks after unmount/socket replacement', () => {
  const socket = new FakeSocket();
  const rendered = renderHook(({ connection }) => useGameClient(connection), { initialProps: { connection: socket }, wrapper: StrictMode });
  act(() => rendered.result.current.actions.joinLobby('Player'));
  act(() => offerPower(socket));
  const oldActions = rendered.result.current.actions;
  const late = powerEvents.map(event => [...socket.listeners.get(event)][0]);
  for (const event of powerEvents) expect(socket.listeners.get(event).size).toBe(1);
  const replacement = new FakeSocket();
  rendered.rerender({ connection: replacement });
  for (const listeners of socket.listeners.values()) expect(listeners.size).toBe(0);
  const before = rendered.result.current.state;
  act(() => {
    late[0](activation()); late[1](peek);
    oldActions.choosePowerTargets({ playerId: 'p1', handSlotId: 2 }); oldActions.skipPower();
  });
  expect(rendered.result.current.state).toBe(before);
  expect(commands(socket)).toEqual([]);
  rendered.unmount();
  for (const listeners of replacement.listeners.values()) expect(listeners.size).toBe(0);
  act(() => { late[1](peek); oldActions.choosePowerTargets({ playerId: 'p1', handSlotId: 2 }); oldActions.skipPower(); });
  expect(commands(socket)).toEqual([]);
});

it('opponent actions reject own/missing targets and lock all turn commands immediately', () => {
  const { socket, result } = hook('p1', 'opponentPeek');
  act(() => socket.receive('powerActivated', activation('opponentPeek')));
  act(() => {
    for (const target of [{ playerId: 'p1', handSlotId: 2 }, { playerId: 'outsider', handSlotId: 2 }, { playerId: 'p2', handSlotId: 8 }]) result.current.actions.choosePowerTargets(target);
  });
  expect(commands(socket)).toEqual([]);
  const old = result.current.actions;
  act(() => {
    old.choosePowerTargets({ playerId: 'p3', handSlotId: 2 });
    old.choosePowerTargets({ playerId: 'p4', handSlotId: 2 });
    old.skipPower(); old.drawFromDeck(); old.replaceHandCard(1);
  });
  expect(commands(socket)).toEqual([{ event: 'choosePowerTargets', payload: { peekTarget: { playerId: 'p3', handSlotId: 2 } }, ack: expect.any(Function) }]);
  act(() => socket.reject({ code: 'INVALID_POWER_TARGET', message: 'Retry' }));
  act(() => old.choosePowerTargets({ playerId: 'p4', handSlotId: 2 }));
  expect(commands(socket)[1].payload.peekTarget.playerId).toBe('p4');
});
