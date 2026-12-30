// Four independent App instances share only the real server and a known deal order.
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { io as connectClient } from 'socket.io-client';
import { expect } from 'vitest';
import { createServer } from '../../../server/src/server.js';
import { createGameState } from '../../../server/src/game/state.js';
import { CARD_BACK_IMAGE, CARD_IMAGES } from '../../../shared/cardCatalog.js';
import { App } from '../../src/App.jsx';

// Reserve actual cards before the deal. Slots are dealt round-robin, then draws pop from the top.
function orderedDeck(hands, draws) {
  const opening = [0, 1, 2, 3].flatMap(slot => hands.map(hand => hand[slot]));
  return deck => {
    const ordered = [...opening, ...draws].map(id => {
      const index = deck.findIndex(card => card.cardId === id);
      if (index < 0) throw new Error('Missing physical card for face ' + id);
      return deck.splice(index, 1)[0];
    });
    deck.push(...ordered.reverse());
  };
}

export async function connectedGame({
  hands = [[27, 28, 29, 30], [31, 32, 33, 34], [35, 36, 37, 38], [39, 40, 41, 42]],
  draws = [], starter = 0, finalMatchGraceMs,
} = {}) {
  const { httpServer, io, gameState } = createServer({
    gameState: createGameState(finalMatchGraceMs),
    random: () => starter / 4, prepareDeck: orderedDeck(hands, draws),
  });
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const sockets = [], views = [];
  const user = userEvent.setup();
  const query = index => within(views[index].container);
  const hand = (viewer, seat) => within(query(viewer).getByRole('listitem', { name: 'Seat ' + seat }));
  const button = (index, name) => query(index).getByRole('button', { name });

  async function close() {
    views.forEach(view => view.unmount());
    sockets.forEach(socket => socket.disconnect());
    await new Promise(resolve => io.close(resolve));
  }

  // Check both turn ownership and the controls that become available after the acknowledgement.
  async function expectTurn(owner) {
    await waitFor(() => {
      expect(gameState.turn).toBe(sockets[owner].id);
      expect(gameState.turnStep).toBe('awaitingDraw');
      for (const [index, view] of views.entries()) {
        expect(view.container.querySelector('[aria-current="true"]')).toHaveAttribute('aria-label', 'Seat ' + (owner + 1));
        expect(button(index, 'Draw from deck')).toHaveProperty('disabled', index !== owner);
        expect(query(index).queryByAltText(/Drawn card/)).not.toBeInTheDocument();
        const top = gameState.discardPile.cards.at(-1);
        if (top) {
          expect(query(index).getByAltText('Discard pile')).toHaveAttribute('src', CARD_IMAGES[top.cardId]);
          // A completed command must also release the previous player's controls.
          if (!gameState.matchAttemptedBy.has(sockets[index].id)) {
            expect(view.container.querySelector('button[data-card-action="match"]:enabled')).toBeEnabled();
          }
        }
      }
    });
  }

  async function drawPower(owner) {
    const held = gameState.deck.cards.at(-1);
    await user.click(button(owner, 'Draw from deck'));
    await waitFor(() => {
      expect(button(owner, 'Use')).toBeEnabled();
      expect(query(owner).queryByRole('button', { name: 'Discard drawn card' })).not.toBeInTheDocument();
      for (const viewer of views.keys()) {
        const face = viewer === owner ? 'up' : 'down';
        expect(query(viewer).getByAltText('Drawn card for Player ' + (owner + 1) + ', face ' + face))
          .toHaveAttribute('src', viewer === owner ? CARD_IMAGES[held.cardId] : CARD_BACK_IMAGE);
        if (viewer !== owner) expect(query(viewer).queryByRole('button', { name: 'Use' })).not.toBeInTheDocument();
      }
    });
    return held;
  }

  async function addPlayer(name) {
    const index = sockets.length;
    const socket = connectClient('http://127.0.0.1:' + httpServer.address().port, {
      autoConnect: false, reconnection: false, forceNew: true, transports: ['websocket'],
    });
    sockets.push(socket);
    views.push(render(<App socket={socket} />));
    await waitFor(() => expect(query(index).getByRole('status')).toHaveTextContent('Connected'));
    fireEvent.change(query(index).getByRole('textbox'), { target: { value: name } });
    fireEvent.click(button(index, 'Join table'));
    await waitFor(() => expect(query(index).queryByRole('dialog')).not.toBeInTheDocument());
    return index;
  }

  try {
    for (let seat = 1; seat <= 4; seat++) await addPlayer('Player ' + seat);
    for (const index of views.keys()) fireEvent.click(button(index, 'Ready Up'));
    for (const index of views.keys()) {
      await query(index).findByRole('region', { name: 'Memorization board' });
      await waitFor(() => {
        expect(button(index, 'Ready Up')).toBeEnabled();
        expect(query(index).getAllByAltText(/face up/)).toHaveLength(2);
        for (const slot of [2, 4]) {
          expect(hand(index, index + 1).getByAltText('Slot ' + slot + ', face up'))
            .toHaveAttribute('src', CARD_IMAGES[hands[index][slot - 1]]);
        }
      });
    }
    for (const index of views.keys()) fireEvent.click(button(index, 'Ready Up'));
    await expectTurn(starter);
    for (const index of views.keys()) expect(query(index).getAllByAltText(/face down/)).toHaveLength(16);
    return { sockets, views, gameState, io, user, query, hand, button, drawPower, expectTurn, addPlayer, close };
  } catch (error) {
    await close();
    throw error;
  }
}
