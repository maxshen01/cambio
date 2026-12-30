// Setup phase and eligibility checks. Hand contents validate a phase without defining it.
import { SEATS } from "./seats.js";
/** @typedef {import("./types.js").GameState} GameState */

/** Initial waiting table with no hands dealt. @param {GameState} state */
export function isWaitingForPlayers(state) {
    return (
        state.phase === "waitingForPlayers" &&
        state.players.every((player) => player.hand.length === 0)
    );
}

/** Only a scored game can offer a rematch. @param {GameState} state */
export function isRoundOver(state) {
    return state.phase === "roundOver" && state.completedResult !== null;
}

/** Both the initial table and results accept new occupants and reversible ready marks.
 * @param {GameState} state */
export function isWaitingForDeal(state) {
    return isWaitingForPlayers(state) || isRoundOver(state);
}

/** Identify the phase even if a damaged deal needs cancellation. @param {GameState} state */
export function isMemorization(state) {
    return state.phase === "memorization";
}

/** Each seat must have exactly one connected occupant. @param {GameState} state */
export function hasFullTable(state) {
    return (
        state.players.length === SEATS.length &&
        state.players.every((player) => player.connected) &&
        SEATS.every((seat) =>
            state.players.some((player) => player.seatId === seat),
        )
    );
}

/** Only complete opening hands can be confirmed or enter play. @param {GameState} state */
export function canConfirmMemorization(state) {
    return (
        isMemorization(state) &&
        hasFullTable(state) &&
        state.players.every(hasCompleteOpeningHand)
    );
}

/** @param {import('./types.js').Player} player */
function hasCompleteOpeningHand(player) {
    const requiredSlots = [1, 2, 3, 4];
    if (player.hand.length !== requiredSlots.length) return false;
    for (const id of requiredSlots) {
        const slot = player.hand.find(slot => slot.handSlotId === id);
        if (slot?.card == null) return false;
    }
    return true;
}

/** Whether four players have ready marks, locking unready before the synchronous deal. @param {GameState} state */
export function isAllReady(state) {
    return state.players.filter((player) => player.isReady).length === 4;
}
