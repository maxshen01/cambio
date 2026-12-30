// Command ownership, timeouts and session boundaries without a network.
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { App } from '../../src/App.jsx';
import { afterEach, expect, it, vi } from 'vitest';
import { useGameClient } from '../../src/game/useGameClient.js';
import { FakeSocket } from '../helpers/fakeSocket.js';
import { players, cards } from '../helpers/powerClient.js';

afterEach(() => vi.useRealTimers());

const identity = { ok: true, playerId: 'p1', seatId: 1 };
const rejection = { ok: false, error: { code: 'ROOM_FULL', message: 'Full' } };

function session() {
  const socket = new FakeSocket();
  const hook = renderHook(client => useGameClient(client), { initialProps: socket });
  act(() => hook.result.current.actions.joinLobby('One'));
  return { ...hook, socket };
}

it('holds Ready through the deal and first turn until its own callback', () => {
  const { result, socket } = session();
  act(() => {
    socket.receive('playerJoined', { players: players.map(p => ({ ...p, isReady: false })) });
    socket.emissions[0].ack(identity);
    result.current.actions.toggleReady();
    socket.receive('playerReady', { playerId: 'p1' });
    socket.receive('dealComplete', { dealId: 1, cards });
    result.current.actions.toggleReady();
  });
  expect(socket.emissions).toHaveLength(2);
  expect(result.current.state).toMatchObject({ readyPending: true, pendingRequest: null });
  expect(result.current.permissions.canReady).toBe(false);
  act(() => {
    socket.emissions[1].ack({ ok: true });
    result.current.actions.toggleReady();
    socket.emissions[1].ack(rejection);
    socket.receive('turnChanged', { playerId: 'p1' });
  });
  expect(result.current.state.error).toBeNull();
  expect(result.current.permissions.canDraw).toBe(false);
  act(() => socket.emissions[2].ack({ ok: true }));
  expect(result.current.permissions.canDraw).toBe(true);
});

it('protects a same-render draw retry from the previous callback and overlapping actions', () => {
  const { result, socket } = session();
  const actions = result.current.actions;
  act(() => {
    socket.receive('playerJoined', { players });
    socket.emissions[0].ack(identity);
    socket.receive('dealComplete', { dealId: 1, cards });
    socket.receive('turnChanged', { playerId: 'p1' });
    actions.drawFromDeck();
    const first = socket.emissions[1];
    first.ack({ ok: false, error: { code: 'NOT_YOUR_TURN', message: 'Rejected' } });
    actions.drawFromDeck();
    first.ack({ ok: true });
    actions.drawFromDeck();
  });
  expect(socket.emissions.map(item => item.event)).toEqual(['joinRoom', 'drawCard', 'drawCard']);
  expect(result.current.state.pendingRequest).toEqual({ action: 'drawCard', source: 'deck' });
  expect(result.current.permissions.canDraw).toBe(false);
  act(() => {
    socket.receive('cardDrawn', { playerId: 'p1', source: 'deck', faceUp: true, cardId: 6, availablePower: null });
    socket.accept();
  });
  expect(result.current.state.pendingRequest).toBeNull();
  expect(result.current.permissions.canDiscardDrawn).toBe(true);
});

it('expires an unknown outcome after ten seconds without retry or late recovery', () => {
  vi.useFakeTimers();
  const { result, socket } = session();
  act(() => vi.advanceTimersByTime(9999));
  expect(result.current.state.joinPending).toBe(true);
  act(() => vi.advanceTimersByTime(1));
  expect(result.current.state.connection).toBe('lost');
  expect(result.current.state.error.message).toMatch(/unknown.*reload/i);
  act(() => {
    socket.emissions[0].ack(identity);
    result.current.actions.joinLobby('Two');
  });
  expect(socket.emissions).toHaveLength(1);
  expect(result.current.state.identity).toBeNull();
});

it('offers reload when a readiness acknowledgement never arrives', () => {
  vi.useFakeTimers();
  const socket = new FakeSocket();
  render(<App socket={socket} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'One' } });
  fireEvent.click(screen.getByRole('button', { name: 'Join table' }));
  act(() => {
    socket.receive('playerJoined', { players: [{ ...players[0], isReady: false }] });
    socket.emissions[0].ack(identity);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Ready Up' }));
  act(() => vi.advanceTimersByTime(10_000));
  expect(screen.getByRole('alert')).toHaveTextContent(/outcome is unknown/i);
  expect(screen.getByRole('button', { name: 'Reload to rejoin' })).toBeEnabled();
  expect(socket.emissions.map(item => item.event)).toEqual(['joinRoom', 'ready']);
});

it('a private draw event cannot prevent timeout or enable a second command', () => {
  vi.useFakeTimers();
  const { result, socket } = session();
  const actions = result.current.actions;
  act(() => {
    socket.receive('playerJoined', { players });
    socket.emissions[0].ack(identity);
    socket.receive('dealComplete', { dealId: 1, cards });
    socket.receive('turnChanged', { playerId: 'p1' });
    actions.drawFromDeck();
    socket.receive('cardDrawn', { playerId: 'p1', source: 'deck', faceUp: true, cardId: 6, availablePower: null });
    actions.discardDrawnCard();
  });
  expect(result.current.state.drawnCard.cardId).toBe(6);
  act(() => {
    vi.advanceTimersByTime(10_000);
    socket.accept();
    actions.drawFromDeck();
  });
  expect(result.current.state).toMatchObject({ connection: 'lost', cards: [], drawnCard: null, pendingRequest: null });
  expect(socket.emissions.map(item => item.event)).toEqual(['joinRoom', 'drawCard']);
});

it('ignores a replaced socket and a duplicate callback after a retry', () => {
  const { socket, result, rerender } = session();
  const replacement = new FakeSocket();
  rerender(replacement);
  act(() => {
    result.current.actions.joinLobby('Two');
    socket.emissions[0].ack(identity);
    replacement.emissions[0].ack(rejection);
    result.current.actions.joinLobby('Three');
    replacement.emissions[0].ack(identity);
  });
  expect(result.current.state).toMatchObject({ identity: null, joinPending: true, error: null });
  expect(replacement.emissions).toHaveLength(2);
});
