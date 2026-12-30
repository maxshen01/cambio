// Readiness, dealing, and first-turn rules; socket handlers coordinate their order.
import { DomainError } from "./domainError.js";
import { createDeck, shuffleDeck } from "./deck.js";
import { resetSetup } from "./state.js";
import {
    isWaitingForDeal,
    canConfirmMemorization,
    hasFullTable,
    isAllReady,
} from "./selectors.js";
import { playersInSeatOrder } from "./seats.js";
/** @typedef {import('./types.js').GameState} GameState */

/** Confirm readiness for a deal or confirm memorization once per player.
 * @param {GameState} state
 * @param {string} id */
export function readyPlayer(state, id) {
    const player = state.players.find((candidate) => candidate.id === id);
    if (!player) {
        throw new DomainError("NOT_IN_ROOM", "You are not in this room.");
    }
    const canReady = isWaitingForDeal(state) || canConfirmMemorization(state);
    if (!player.connected || !canReady) {
        throw new DomainError(
            "READY_NOT_AVAILABLE",
            "Ready is not available right now.",
        );
    }
    if (player.isReady) return false;
    player.isReady = true;
    return true;
}

/** Withdraw readiness for a deal unless all four players are already ready.
 * @param {GameState} state
 * @param {string} id */
export function unreadyPlayer(state, id) {
    const player = state.players.find((candidate) => candidate.id === id);
    if (!player) {
        throw new DomainError("NOT_IN_ROOM", "You are not in this room.");
    }
    if (!player.connected || !isWaitingForDeal(state) || isAllReady(state)) {
        throw new DomainError(
            "READY_NOT_AVAILABLE",
            "Ready is not available right now.",
        );
    }
    if (!player.isReady) return false;
    player.isReady = false;
    return true;
}

/** Deal once all four seats are connected and ready; ineligible rooms stay unchanged.
 * Call only after broadcasting the fourth pre-deal playerReady notice.
 * @param {GameState} state
 * @param {() => number} [random]
 * @param {(cards: import('./types.js').Card[]) => void} [prepareDeck] Optional development ordering before dealing.
 * @returns {boolean}
 */
export function dealIfReady(state, random = Math.random, prepareDeck) {
    if (!isWaitingForDeal(state) || !hasFullTable(state) || !isAllReady(state)) {
        return false;
    }

    const cards = shuffleDeck(createDeck(), random);
    prepareDeck?.(cards);
    const players = playersInSeatOrder(state.players);
    resetSetup(state, players);
    state.deck.cards = cards;
    /** @type {(1 | 2 | 3 | 4)[]} */
    const slots = [1, 2, 3, 4];
    for (const handSlotId of slots) {
        for (const player of players) {
            const card = cards.pop();
            if (!card) throw new Error("Opening deck exhausted");
            player.hand.push({ handSlotId, card });
        }
    }
    state.phase = "memorization";
    return true;
}

/** Choose the starter once; call after broadcasting the fourth playerReady notice.
 * @param {import('./types.js').GameState} state
 * @param {() => number} [random] Uniform sample in [0, 1).
 * @returns {boolean}
 */
export function startPlayIfReady(state, random = Math.random) {
    if (!canConfirmMemorization(state) || !isAllReady(state)) return false;
    const players = playersInSeatOrder(state.players);
    const starter = players[Math.floor(random() * players.length)];
    state.phase = "active";
    state.turn = starter.id;
    state.turnStep = "awaitingDraw";
    return true;
}
