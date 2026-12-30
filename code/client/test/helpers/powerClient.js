// Independent client fixtures for peek state and fake-socket action tests.
import { initialGameClientState } from '../../src/game/gameClientState.js';

export const players = [1, 2, 3, 4].map(seatId => ({
  playerId: `p${seatId}`, seatId, displayName: `Player ${seatId}`, connected: true, isReady: true,
}));
export const cards = players.flatMap(player => [1, 2, 3, 4].map(handSlotId => ({
  playerId: player.playerId, handSlotId, faceUp: false,
})));
export const powerEvents = ['powerActivated', 'powerPeekResult'];
export const peek = { targets: [{ playerId: 'p1', handSlotId: 2, faceUp: true, cardId: 12 }] };

// Skip setup for isolated transitions, starting before the current player's draw.
export function activeClientState(localId = 'p1') {
  const { seatId } = players.find(player => player.playerId === localId);
  return {
    ...initialGameClientState(true), identity: { playerId: localId, seatId },
    players: structuredClone(players), stage: 'active', turnPlayerId: 'p1', cards: structuredClone(cards),
    discardTop: { cardId: 4 },
  };
}

const powerFaces = { selfPeek: 7, opponentPeek: 9, blindSwap: 11, onePeekSwap: 12, twoPeekSwap: 13 };

export function powerDraw(power = 'selfPeek', localId = 'p1') {
  return localId === 'p1'
    ? { playerId: 'p1', source: 'deck', faceUp: true, cardId: powerFaces[power], availablePower: power }
    : { playerId: 'p1', source: 'deck', faceUp: false, availablePower: null };
}

export function activation(power = 'selfPeek') {
  return { playerId: 'p1', cardId: powerFaces[power], power };
}

// Inject a joined board and an offered draw for focused interaction tests.
export function offerPower(socket, localId = 'p1', power = 'selfPeek') {
  socket.receive('playerJoined', { players });
  const { seatId } = players.find(player => player.playerId === localId);
  socket.emissions.find(entry => entry.event === 'joinRoom').ack({ ok: true, playerId: localId, seatId });
  socket.receive('dealComplete', { dealId: 1, cards });
  socket.receive('turnChanged', { playerId: 'p1' });
  socket.receive('cardDrawn', powerDraw(power, localId));
}

// Start at a visible self-peek without submitting the preceding commands.
export function revealPeek(socket, localId = 'p1') {
  socket.receive('powerActivated', activation());
  socket.receive('powerPeekResult', localId === 'p1' ? peek
    : { targets: [{ playerId: 'p1', handSlotId: 2, faceUp: false }] });
}
