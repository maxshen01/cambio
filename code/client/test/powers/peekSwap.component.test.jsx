// Queen/king peeks stay private until the server confirms completion.
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { App } from '../../src/App.jsx';
import { FakeSocket } from '../helpers/fakeSocket.js';
import { activatePowerClient, activation } from '../helpers/powerClient.js';

async function board(power = 'twoPeekSwap') {
  const socket = new FakeSocket();
  const view = render(<StrictMode><App socket={socket} /></StrictMode>);
  const user = userEvent.setup();
  await user.type(screen.getByRole('textbox'), 'Player');
  await user.click(screen.getByRole('button', { name: 'Join lobby' }));
  act(() => activatePowerClient(socket, 'p1', power));
  await screen.findByRole('img', { name: /Drawn card for Player 1/ });
  await user.click(screen.getByRole('button', { name: 'Use', exact: true }));
  act(() => socket.receive('powerActivated', activation(power)));
  act(() => socket.accept());
  return { socket, user, ...view };
}
const hand = seat => within(screen.getByRole('listitem', { name: `Seat ${seat}` }));
const peek = (seat, slot) => hand(seat).getByRole('button', { name: `Peek at slot ${slot}` });
const swap = (seat, slot = 1) => hand(seat).getByRole('button', { name: `Swap slot ${slot}` });
const targets = [1, 2].map(handSlotId => ({ playerId: 'p1', handSlotId, faceUp: true, cardId: handSlotId + 1 }));

it('king selects two cards in one hand, then acknowledgement opens a fresh different-player swap', async () => {
  const { socket, user, container } = await board();
  expect(peek(1, 1)).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(socket.emissions.filter(e => e.event === 'choosePowerTargets')).toHaveLength(0);
  await user.click(peek(1, 1));
  expect(container.querySelectorAll('.setup-hand__slot--selected')).toHaveLength(0);
  await user.click(peek(1, 1));
  await user.click(peek(1, 2));
  expect(container.querySelectorAll('.setup-hand__slot--selected')).toHaveLength(2);
  expect(peek(2, 1)).toBeDisabled();
  await user.click(peek(1, 2));
  await user.click(peek(1, 2));
  expect(socket.emissions.filter(e => e.event === 'choosePowerTargets')).toEqual([
    { event: 'choosePowerTargets', payload: { peekTargets: [{ playerId: 'p1', handSlotId: 1 }, { playerId: 'p1', handSlotId: 2 }] }, ack: expect.any(Function) },
  ]);
  act(() => socket.receive('powerPeekResult', { targets }));
  act(() => socket.accept());
  expect(hand(1).getAllByRole('img', { name: /face up/ })).toHaveLength(2);
  const firstCard = hand(1).getByRole('button', { name: 'Finish peek at slot 1' });
  expect(firstCard).toHaveFocus();
  expect(screen.getAllByRole('button', { name: /Finish peek/ })).toHaveLength(2);
  expect(screen.getByText('Click either revealed card to finish your peek.')).toBeVisible();
  await user.keyboard(' ');
  fireEvent.click(firstCard);
  expect(socket.emissions.filter(e => e.event === 'finishPowerPeek')).toHaveLength(1);
  expect(hand(1).queryByRole('img', { name: /face up/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Finish peek at slot/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Swap slot/ })).not.toBeInTheDocument();
  act(() => socket.accept('awaitingSwap'));
  expect(screen.getByRole('button', { name: "Don't use" })).toBeEnabled();
  expect(container.querySelectorAll('.setup-hand__slot--selected')).toHaveLength(0);
  expect(swap(1)).toHaveFocus();
  await user.click(swap(2)); await user.click(swap(3));
  expect(socket.emissions.filter(e => e.event === 'choosePowerSwap')).toEqual([
    { event: 'choosePowerSwap', payload: { first: { playerId: 'p2', handSlotId: 1 }, second: { playerId: 'p3', handSlotId: 1 } }, ack: expect.any(Function) },
  ]);
  act(() => socket.reject({ code: 'INVALID_POWER_TARGET', message: 'Retry swap' }));
  expect(swap(1)).toBeEnabled();
  expect(hand(1).queryByRole('img', { name: /face up/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: "Don't use" }));
  act(() => { socket.receive('discardPileUpdated', { top: { cardId: 13 } }); socket.receive('turnChanged', { playerId: 'p2' }); });
  expect(screen.queryByRole('img', { name: /Drawn card/ })).not.toBeInTheDocument();
});

it('a rejected king completion restores both original faces and allows one fresh retry', async () => {
  const { socket, user } = await board();
  await user.click(peek(1, 1));
  await user.click(peek(1, 2));
  act(() => {
    socket.receive('powerPeekResult', { targets });
    socket.accept();
  });
  const faces = () => hand(1).queryAllByRole('img', { name: /face up/ }).map(image => image.src);
  const original = faces();
  expect(original).toHaveLength(2);
  await user.click(hand(1).getByRole('button', { name: 'Finish peek at slot 2' }));
  expect(faces()).toEqual([]);
  const firstReply = socket.emissions.at(-1).ack;
  act(() => socket.reject({ code: 'POWER_NOT_AVAILABLE', message: 'Try again' }));
  expect(faces()).toEqual(original);
  await user.click(hand(1).getByRole('button', { name: 'Finish peek at slot 1' }));
  act(() => firstReply({ ok: true, next: 'awaitingSwap' }));
  expect(faces()).toEqual([]);
  expect(screen.queryByRole('button', { name: /Swap slot|Don't use/ })).not.toBeInTheDocument();
  act(() => socket.accept('awaitingSwap'));
  expect(swap(1)).toBeEnabled();
  expect(socket.emissions.filter(item => item.event === 'finishPowerPeek')).toHaveLength(2);
});

it('queen submits its first peek click and restores the face and its action after rejection', async () => {
  const { socket, user } = await board('onePeekSwap');
  await user.click(peek(2, 2)); fireEvent.click(peek(1, 1));
  expect(socket.emissions.find(e => e.event === 'choosePowerTargets').payload).toEqual({ peekTargets: [{ playerId: 'p2', handSlotId: 2 }] });
  act(() => socket.receive('powerPeekResult', { targets: [{ playerId: 'p2', handSlotId: 2, faceUp: true, cardId: 6 }] }));
  act(() => socket.accept());
  await user.click(screen.getByRole('button', { name: 'Finish peek at slot 2' }));
  expect(socket.emissions.at(-1).event).toBe('finishPowerPeek');
  act(() => socket.reject({ code: 'POWER_NOT_AVAILABLE', message: 'Retry peek completion' }));
  expect(document.querySelectorAll('.setup-hand__slot--selected')).toHaveLength(0);
  expect(screen.getByRole('button', { name: 'Finish peek at slot 2' })).toBeEnabled();
  expect(hand(2).getByRole('img', { name: 'Slot 2, face up' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Finish peek at slot 2' }));
  expect(hand(2).queryByRole('img', { name: /face up/ })).not.toBeInTheDocument();
  act(() => socket.accept('awaitingSwap'));
  expect(swap(1)).toBeEnabled();
});
