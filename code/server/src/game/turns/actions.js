// Declare Cambio, draw from either pile, and resolve ordinary discards and replacements.
import { requireTurnPlayer, finishTurn, advanceTurn } from './lifecycle.js';
import { addToHand } from '../handAdditions.js';
import { DomainError } from '../domainError.js';
import { isLiveGame } from '../recovery.js';
import { refillDeck } from '../deck.js';
/** @typedef {import('../types.js').GameState} GameState */

/** Record the declaration without resolving the turn. Only the giver may call during settlement.
 * @param {GameState} state @param {string} id
 */
export function callCambio(state, id) {
  const player = state.players.find(player => player.id === id && player.connected);
  if (!player) throw new DomainError('NOT_IN_ROOM', 'You are not in this room.');
  if (state.cambioCalledBy !== null) {
    throw new DomainError('CAMBIO_ALREADY_CALLED', 'Cambio has already been called.');
  }
  if (state.phase !== 'active' || state.turn === null || state.turnStep === null) {
    throw new DomainError('CAMBIO_NOT_AVAILABLE', 'Cambio requires a turn in progress.');
  }
  if (state.turn !== id) throw new DomainError('NOT_YOUR_TURN', 'It is not your turn.');
  if (state.pendingMatch && state.pendingMatch.matcherPlayerId !== id) {
    throw new DomainError('MATCH_RESOLVING', 'Wait for the other player to give a card.');
  }
  state.cambioCalledBy = id;
  player.calledCambio = true;
}

/** Only a discard pickup with no replacement target resolves during the draw.
 * @param {GameState} state @param {string} id @param {unknown} payload
 * @param {() => number} [random]
 * @returns {{ kind: 'pending', player: import('../types.js').Player } | { kind: 'placed', slot: import('../types.js').HandSlot }}
 */
export function drawCard(state, id, payload, random = Math.random) {
  const player = requireTurnPlayer(state, id);
  if (!payload || typeof payload !== 'object' || !('source' in payload)
    || (payload.source !== 'deck' && payload.source !== 'discard')) {
    throw new DomainError('INVALID_DRAW_SOURCE', 'Choose the deck or discard pile to draw a card.');
  }
  if (!isLiveGame(state) || state.turnStep !== 'awaitingDraw' || state.pendingPower
    || state.players.some(player => player.drawnCard)) {
    throw new DomainError('DRAW_NOT_AVAILABLE', 'Drawing is not available right now.');
  }
  const source = payload.source;
  const pile = source === 'deck' ? state.deck.cards : state.discardPile.cards;
  const card = pile.at(-1);
  if (!card) throw new DomainError(source === 'deck' ? 'DECK_EMPTY' : 'DISCARD_EMPTY',
    source === 'deck' ? 'The deck is empty.' : 'The discard pile is empty.');
  pile.pop();
  if (source === 'discard') state.discardPile.topMatchStatus = pile.length ? 'exposed' : null;
  if (source === 'discard' && player.hand.length === 0) {
    const slot = addToHand(player, card);
    refillDeck(state, random);
    advanceTurn(state, player);
    return { kind: 'placed', slot };
  }
  Object.assign(player, { drawnCard: card, drawnFrom: source, drawnCardRevealed: false });
  state.turnStep = 'awaitingDrawnCardResolution';
  refillDeck(state, random);
  return { kind: 'pending', player };
}

/** Validate a resolution while leaving rejected requests completely unchanged.
 * @param {GameState} state @param {string} id
 */
function requireResolutionPlayer(state, id) {
  const player = requireTurnPlayer(state, id);
  if (!isLiveGame(state) || state.turnStep !== 'awaitingDrawnCardResolution' || state.pendingPower) {
    throw new DomainError('RESOLUTION_NOT_AVAILABLE', 'Card resolution is not available right now.');
  }
  if (!player.drawnCard) throw new DomainError('NO_DRAWN_CARD', 'You have no drawn card.');
  return player;
}

/** Only an ordinary deck draw can be discarded directly.
 * @param {GameState} state @param {string} id @param {() => number} [random]
 */
export function discardDrawnCard(state, id, random = Math.random) {
  const player = requireResolutionPlayer(state, id);
  if (player.drawnFrom === 'discard') {
    throw new DomainError('MUST_SWAP_DISCARD_DRAW', 'Replace one of your hand cards with the discard draw.');
  }
  if (player.drawnCard?.power) {
    throw new DomainError('POWER_CHOICE_REQUIRED', 'Use the power, skip it, or replace a hand card.');
  }
  finishTurn(state, player, /** @type {import('../types.js').Card} */ (player.drawnCard), random);
}

/** Replace an occupied own-hand slot facedown, then discard its displaced card.
 * @param {GameState} state @param {string} id @param {unknown} payload
 * @param {() => number} [random]
 * @returns {import('../types.js').HandSlot['handSlotId']}
 */
export function swapDrawnCard(state, id, payload, random = Math.random) {
  const player = requireResolutionPlayer(state, id);
  const target = payload && typeof payload === 'object' && 'target' in payload ? payload.target : null;
  if (!target || typeof target !== 'object' || !('playerId' in target) || target.playerId !== id
    || !('handSlotId' in target)) throw new DomainError('INVALID_TARGET', 'Choose one of your occupied hand slots.');
  const slot = player.hand.find(slot => slot.handSlotId === target.handSlotId);
  if (!slot) throw new DomainError('INVALID_TARGET', 'Choose one of your occupied hand slots.');
  const displaced = slot.card;
  slot.card = /** @type {import('../types.js').Card} */ (player.drawnCard);
  finishTurn(state, player, displaced, random);
  return slot.handSlotId;
}
