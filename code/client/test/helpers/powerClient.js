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

export function powerClientState(localId = 'p1') {
  return {
    ...initialGameClientState(true), identity: { playerId: localId, seatId: localId === 'p1' ? 1 : 2 },
    players: structuredClone(players), stage: 'active', turnPlayerId: 'p1', cards: structuredClone(cards),
    drawnCard: localId === 'p1' ? { playerId: 'p1', source: 'deck', faceUp: true, cardId: 7 }
      : { playerId: 'p1', source: 'deck', faceUp: false },
    discardTop: { cardId: 4 },
  };
}

const powerFaces = { selfPeek: 7, opponentPeek: 9, blindSwap: 11, onePeekSwap: 12, twoPeekSwap: 13 };

export function activation(power = 'selfPeek') {
  return { playerId: 'p1', cardId: powerFaces[power], power };
}

export function activatePowerClient(socket, localId = 'p1', power = 'selfPeek') {
  socket.receive('playerJoined', { players });
  socket.emissions.find(entry => entry.event === 'joinRoom').ack({ ok: true, playerId: localId, seatId: localId === 'p1' ? 1 : 2 });
  socket.receive('dealComplete', { cards });
  socket.receive('turnChanged', { playerId: 'p1' });
  socket.receive('cardDrawn', localId === 'p1'
    ? { playerId: 'p1', source: 'deck', faceUp: true, cardId: powerFaces[power], availablePower: power }
    : { playerId: 'p1', source: 'deck', faceUp: false, availablePower: null });
}

export function revealPeek(socket) {
  socket.receive('powerActivated', activation());
  socket.receive('powerPeekResult', peek);
}
