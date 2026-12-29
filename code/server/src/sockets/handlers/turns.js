// Adapts turns, peeks, and blind swaps to authorized views and ordered notifications.
import { callCambio, drawCard, discardDrawnCard, swapDrawnCard } from "../../game/turns/actions.js";
import {
    usePower,
    choosePowerTargets,
    skipPower,
    finishPowerPeek,
    choosePowerSwap,
} from "../../game/turns/powers.js";
import { toDrawnCardView } from "../../game/views/drawnCardView.js";
import { toPowerPeekResult } from "../../game/views/powerPeekView.js";
import { PLAYER_ROOM } from "../rooms.js";
import { createCommandBoundary, requireEmptyPayload } from "../boundary.js";
import { logSocket } from "../log.js";

/** Register deck/discard and power actions through the shared error boundary.
 * @param {import('../types.js').GameServer} io
 * @param {import('../types.js').GameSocket} socket
 * @param {import('../../game/types.js').GameState} state
 * @param {import('../types.js').GameBoundary} run
 * @param {() => void} startCompletionTimer
 * @param {() => number} [random]
 */
export function registerTurns(io, socket, state, run, startCompletionTimer, random = Math.random) {
    const command = createCommandBoundary(run, socket);
    socket.on("callCambio", (payload, ack) =>
        command("callCambio", ack, () => {
            requireEmptyPayload(payload);
            callCambio(state, socket.id);
            io.to(PLAYER_ROOM).emit("cambioCalled", { playerId: socket.id });
            logSocket("info", socket.id, "callCambio", "accepted");
            return { ok: true };
        }),
    );
    socket.on("drawCard", (payload, ack) =>
        command("drawCard", ack, () => {
            const result = drawCard(state, socket.id, payload, random);
            if (result.kind === "placed") {
                io.to(PLAYER_ROOM).emit("cardDrawn", {
                    playerId: socket.id,
                    source: "discard",
                    faceUp: true,
                    cardId: result.slot.card.cardId,
                    availablePower: null,
                    placedHandSlotId: result.slot.handSlotId,
                });
                publishResolution();
                logSocket("info", socket.id, "drawCard", "accepted", {
                    source: "discard", handSlotId: result.slot.handSlotId,
                });
                return { ok: true };
            }
            const { player } = result;
            for (const recipient of state.players) {
                io.sockets.sockets
                    .get(recipient.id)
                    ?.emit("cardDrawn", toDrawnCardView(player, recipient.id));
            }
            if (player.drawnFrom === "discard") publishDiscardPile();
            logSocket("info", socket.id, "drawCard", "accepted", {
                source: player.drawnFrom === "discard" ? "discard" : "deck",
            });
            return { ok: true };
        }),
    );

    /** Publish only the visible top, never buried cards or pile counts. */
    function publishDiscardPile() {
        const top = state.discardPile.cards.at(-1);
        io.to(PLAYER_ROOM).emit("discardPileUpdated", {
            top: top ? { cardId: top.cardId } : null,
        });
    }

    /** Publish resolution immediately; animations never gate server progression. */
    function publishResolution() {
        publishDiscardPile();
        if (state.turn === null) {
            startCompletionTimer();
            io.to(PLAYER_ROOM).emit("finalMatchGraceStarted", { durationMs: state.finalMatchGraceMs });
        } else {
            io.to(PLAYER_ROOM).emit("turnChanged", { playerId: state.turn });
        }
    }
    socket.on("discardDrawnCard", (payload, ack) =>
        command("discardDrawnCard", ack, () => {
            requireEmptyPayload(payload);
            discardDrawnCard(state, socket.id, random);
            publishResolution();
            logSocket("info", socket.id, "discardDrawnCard", "accepted");
            return { ok: true };
        }),
    );
    socket.on("usePower", (payload, ack) =>
        command("usePower", ack, () => {
            requireEmptyPayload(payload);
            const activation = usePower(state, socket.id);
            io.to(PLAYER_ROOM).emit("powerActivated", activation);
            logSocket("info", socket.id, "usePower", "accepted");
            return { ok: true };
        }),
    );
    socket.on("choosePowerTargets", (payload, ack) =>
        command("choosePowerTargets", ack, () => {
            const result = choosePowerTargets(
                state,
                socket.id,
                payload,
                random,
            );
            if (result.kind === "swap") {
                io.to(PLAYER_ROOM).emit("cardSwapped", {
                    kind: "power",
                    first: result.first,
                    second: result.second,
                });
                publishResolution();
            } else {
                for (const recipient of state.players) {
                    io.sockets.sockets
                        .get(recipient.id)
                        ?.emit(
                            "powerPeekResult",
                            toPowerPeekResult(result, socket.id, recipient.id),
                        );
                }
            }
            logSocket("info", socket.id, "choosePowerTargets", "accepted");
            return { ok: true };
        }),
    );
    socket.on("skipPower", (payload, ack) =>
        command("skipPower", ack, () => {
            requireEmptyPayload(payload);
            skipPower(state, socket.id, random);
            publishResolution();
            logSocket("info", socket.id, "skipPower", "accepted");
            return { ok: true };
        }),
    );
    socket.on("finishPowerPeek", (payload, ack) =>
        command("finishPowerPeek", ack, () => {
            requireEmptyPayload(payload);
            const result = finishPowerPeek(state, socket.id, random);
            if (result.completed) publishResolution();
            logSocket("info", socket.id, "finishPowerPeek", "accepted");
            return /** @type {const} */ ({ ok: true, next: result.completed ? "turnComplete" : "awaitingSwap" });
        }),
    );
    socket.on("choosePowerSwap", (payload, ack) =>
        command("choosePowerSwap", ack, () => {
            const result = choosePowerSwap(state, socket.id, payload, random);
            io.to(PLAYER_ROOM).emit("cardSwapped", {
                kind: "power",
                first: result.first,
                second: result.second,
            });
            publishResolution();
            logSocket("info", socket.id, "choosePowerSwap", "accepted");
            return { ok: true };
        }),
    );
    socket.on("swapDrawnCard", (payload, ack) =>
        command("swapDrawnCard", ack, () => {
            const handSlotId = swapDrawnCard(state, socket.id, payload, random);
            io.to(PLAYER_ROOM).emit("cardSwapped", {
                kind: "drawn",
                target: { playerId: socket.id, handSlotId },
            });
            publishResolution();
            logSocket("info", socket.id, "swapDrawnCard", "accepted", {
                handSlotId,
            });
            return { ok: true };
        }),
    );
}
