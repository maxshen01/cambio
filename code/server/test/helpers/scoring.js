import assert from 'node:assert/strict';
import { createDeck } from '../../src/game/deck.js';
import { createPlayer } from '../../src/game/player.js';

// Each occurrence consumes a separate physical card, even for identical faces.
export function playersWithHands(...hands) {
  const deck = createDeck();
  return hands.map((faces, index) => {
    const seatId = index + 1;
    const player = createPlayer({ id: `p${seatId}`, displayName: `Player ${seatId}`, seatId });
    player.hand = faces.map((face, position) => {
      const cardIndex = deck.findIndex(card => card.cardId === face);
      assert.ok(cardIndex >= 0, `No remaining card with face ${face}`);
      const [card] = deck.splice(cardIndex, 1);
      return { handSlotId: position + 1, card };
    });
    return player;
  });
}
