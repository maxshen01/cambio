// Covers explicit connection recovery and callback lifetime across StrictMode effects.
import { StrictMode } from 'react';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { App } from '../../src/App.jsx';
import { FakeSocket } from '../helpers/fakeSocket.js';
import { useGameClient } from '../../src/game/useGameClient.js';

function player(seatId, playerId, displayName, isReady = false) {
  return { seatId, playerId, displayName, connected: true, isReady };
}

it('guards retry, join, and ready twice in the same render cycle and clears pending actions on loss', () => {
  const socket = new FakeSocket();
  socket.connect = vi.fn();
  const { result } = renderHook(() => useGameClient(socket));
  act(() => socket.receive('connect_error', new Error('offline')));
  act(() => { result.current.actions.retryConnection(); result.current.actions.retryConnection(); });
  expect(socket.connect).toHaveBeenCalledTimes(2);
  act(() => { socket.connected = true; socket.receive('connect'); });
  act(() => { result.current.actions.joinLobby('Alice'); result.current.actions.joinLobby('Alice'); });
  expect(socket.emissions).toHaveLength(1);
  act(() => {
    socket.emissions[0].ack({ ok: true, playerId: 'p1', seatId: 1 });
    socket.receive('playerJoined', { players: [
      { playerId: 'p1', seatId: 1, displayName: 'Alice', connected: true, isReady: false },
    ] });
  });
  act(() => { result.current.actions.toggleReady(); result.current.actions.toggleReady(); });
  expect(socket.emissions).toHaveLength(2);
  expect(result.current.state.readyPending).toBe(true);
  act(() => socket.disconnect());
  expect(result.current).toMatchObject({ state: { connection: 'lost', identity: null, players: [], joinPending: false, readyPending: false } });
  act(() => {
    socket.emissions[0].ack({ ok: true, playerId: 'p1', seatId: 1 });
    socket.receive('playerUnready', { playerId: 'p1' });
    socket.receive('playerDisconnected', { players: [{ playerId: 'p1', seatId: 1 }] });
  });
  expect(result.current).toMatchObject({ state: { connection: 'lost', identity: null, players: [] } });
});

it('shows initial failure and retries once with the same name and socket', async () => {
  const socket = new FakeSocket();
  socket.connect = vi.fn();
  const user = userEvent.setup();
  render(<App socket={socket} />);
  expect(screen.queryByRole('button', { name: 'Retry connection' })).not.toBeInTheDocument();
  await user.type(screen.getByRole('textbox'), 'Alice');
  act(() => socket.receive('connect_error', new Error('offline')));
  expect(screen.getByRole('status')).toHaveTextContent('Connection failed');
  const retry = screen.getByRole('button', { name: 'Retry connection' });
  await user.tab();
  expect(retry).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('textbox')).toHaveFocus();
  await user.tab({ shift: true });
  expect(retry).toHaveFocus();
  await user.click(retry);
  await user.click(retry);
  expect(socket.connect).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Connecting');
  expect(screen.queryByRole('button', { name: 'Retry connection' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox')).toHaveValue('Alice');
  act(() => { socket.connected = true; socket.receive('connect'); });
  await user.click(screen.getByRole('button', { name: 'Join lobby' }));
  expect(socket.emissions[0].payload).toEqual({ displayName: 'Alice' });
});

it('keeps reload keyboard focus inside the lost-connection dialog', async () => {
  const socket = new FakeSocket();
  const user = userEvent.setup();
  render(<App socket={socket} />);
  act(() => socket.disconnect());
  const reload = screen.getByRole('button', { name: 'Reload to rejoin' });
  expect(reload).toHaveFocus();
  await user.tab();
  expect(reload).toHaveFocus();
  await user.tab({ shift: true });
  expect(reload).toHaveFocus();
});

it('does not start overlapping connection attempts during StrictMode mounting', () => {
  const socket = new FakeSocket();
  socket.connect = vi.fn();
  render(<StrictMode><App socket={socket} /></StrictMode>);
  expect(socket.connect).toHaveBeenCalledTimes(1);
  for (const listeners of socket.listeners.values()) expect(listeners.size).toBe(1);
  act(() => socket.receive('connect_error', new Error('offline')));
  expect(screen.getByRole('button', { name: 'Retry connection' })).toBeEnabled();
});

it('cleans StrictMode listeners and invalidates an acknowledgement after unmount', async () => {
  const socket = new FakeSocket();
  const user = userEvent.setup();
  const view = render(<StrictMode><App socket={socket} /></StrictMode>);
  for (const listeners of socket.listeners.values()) expect(listeners.size).toBe(1);
  await user.type(screen.getByRole('textbox'), 'Alice');
  await user.click(screen.getByRole('button', { name: 'Join lobby' }));
  const ack = socket.emissions[0].ack;
  view.unmount();
  for (const listeners of socket.listeners.values()) expect(listeners.size).toBe(0);
  render(<App socket={socket} />);
  act(() => ack({ playerId: 'old', seatId: 1 }));
  expect(screen.getByRole('status')).toHaveTextContent('Connected');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('clears a departed browser’s identity and seats and requires a reload', async () => {
  const user = userEvent.setup();
  const socket = new FakeSocket();
  const view = render(<App socket={socket} />);
  await user.type(screen.getByRole('textbox', { name: /name/i }), 'Alice');
  await user.click(screen.getByRole('button', { name: 'Join lobby' }));
  act(() => socket.emissions[0].ack({ ok: true, playerId: 'p1', seatId: 1 }));
  act(() => socket.receive('playerJoined', { players: [player(1, 'p1', 'Alice')] }));

  await user.click(screen.getByRole('button', { name: 'Ready Up' }));
  expect(screen.getByRole('button', { name: 'Ready Up' })).toBeDisabled();
  act(() => socket.disconnect());
  act(() => socket.receive('playerReady', { playerId: 'p1' }));
  expect(screen.getByRole('dialog', { name: 'Join the lobby' })).toBeInTheDocument();
  expect(within(screen.getByRole('dialog')).getByRole('alert'))
    .toHaveTextContent('Connection lost. Reload to rejoin.');
  expect(screen.getByRole('textbox', { name: /name/i })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Join lobby' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Ready Up', hidden: true })).toBeDisabled();
  expect(screen.getAllByText('Empty')).toHaveLength(4);

  act(() => socket.connect());
  expect(screen.getByRole('button', { name: 'Join lobby' })).toBeDisabled();
  expect(within(screen.getByRole('dialog')).getByRole('alert'))
    .toHaveTextContent('Connection lost. Reload to rejoin.');

  view.unmount();
  expect(socket.listeners.get('disconnect')?.size).toBe(0);
});

it('ignores an old join acknowledgement and events after disconnect', async () => {
  const user = userEvent.setup();
  const socket = new FakeSocket();
  render(<App socket={socket} />);
  await user.type(screen.getByRole('textbox', { name: /name/i }), 'Alice');
  await user.click(screen.getByRole('button', { name: 'Join lobby' }));

  act(() => socket.disconnect());
  act(() => socket.emissions[0].ack({ ok: true, playerId: 'old', seatId: 1 }));
  act(() => socket.receive('playerJoined', { players: [player(1, 'old', 'Alice')] }));
  act(() => socket.reject({ code: 'INVALID_NAME', message: 'Old error' }));

  expect(screen.getByRole('dialog', { name: 'Join the lobby' })).toBeInTheDocument();
  expect(within(screen.getByRole('dialog')).getByRole('alert'))
    .toHaveTextContent('Connection lost. Reload to rejoin.');
  expect(screen.getAllByText('Empty')).toHaveLength(4);
  expect(screen.getByRole('button', { name: 'Join lobby' })).toBeDisabled();
});
