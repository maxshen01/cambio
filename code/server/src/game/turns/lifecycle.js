// Shared ownership checks and completion for ordinary turns and powers.
import { clearDrawnCard } from '../player.js';
import { nextPlayerInSeatOrder } from '../seats.js';
import { DomainError } from '../domainError.js';
import { refillDeck } from '../deck.js';
/** @typedef {import('../types.js').GameState} GameState */

/** Validate membership, turn ownership, and settlement before changing round fields.
 * @param {GameState} state @param {string} id
 */
export function requireTurnPlayer(state, id) {
  const player = state.players.find(player => player.id === id);
  if (!player) throw new DomainError('NOT_IN_ROOM', 'You are not in this room.');
  if (state.turn !== id) throw new DomainError('NOT_YOUR_TURN', 'It is not your turn.');
  if (state.pendingMatch) throw new DomainError('MATCH_RESOLVING', 'Wait for the match to finish.');
  return player;
}

/** Complete a validated resolution, retry refill, and advance once by stable seat order.
 * @param {GameState} state @param {import('../types.js').Player} player
 * @param {import('../types.js').Card} discarded @param {() => number} random
 */
export function finishTurn(state, player, discarded, random) {
  state.discardPile.cards.push(discarded);
  state.discardPile.topMatchStatus = 'eligible';
  state.matchAttemptedBy.clear();
  clearDrawnCard(player);
  state.pendingPower = null;
  refillDeck(state, random);
  advanceTurn(state, player);
}

/** Pass play clockwise, stopping before the caller would take a second turn.
 * Starting grace preserves the current pile and match allowances.
 * @param {GameState} state @param {import('../types.js').Player} player
 * @param {() => number} [now]
 */
export function advanceTurn(state, player, now = Date.now) {
  const next = nextPlayerInSeatOrder(state.players, player.id);
  if (player.id === state.cambioCalledBy) state.phase = 'finalRound';
  if (next.id === state.cambioCalledBy) {
    state.turn = null;
    state.turnStep = null;
    state.finalMatchGraceDeadline = now() + state.finalMatchGraceMs;
    return;
  }
  state.turn = next.id;
  state.turnStep = 'awaitingDraw';
}
