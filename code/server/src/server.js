// Creates the HTTP and Socket.IO server for the shared game room.

import { createServer as createHttpServer } from "node:http";
import { Server } from "socket.io";
import { createGameState } from "./game/state.js";
import { registerJoinRoom } from "./sockets/handlers/joinRoom.js";
import { registerDisconnect } from "./sockets/handlers/disconnect.js";
import { registerReady } from "./sockets/handlers/ready.js";
import { registerTurns } from "./sockets/handlers/turns.js";
import { registerMatching } from "./sockets/handlers/matching.js";
import { logSocket } from "./sockets/log.js";
import { createGameBoundary } from "./sockets/boundary.js";
import { createRoundCompletion } from "./sockets/roundCompletion.js";

/** Build one shared room; injecting state keeps socket tests isolated.
 * @param {{ gameState?: import('./game/types.js').GameState, random?: () => number,
 * prepareDeck?: (cards: import('./game/types.js').Card[]) => void,
 * schedule?: import('./sockets/roundCompletion.js').Schedule }} options
 */
export function createServer({ gameState = createGameState(), random = Math.random, prepareDeck, schedule } = {}) {
    const httpServer = createHttpServer();
    /** @type {import('./sockets/types.js').GameServer} */
    const io = new Server(httpServer);
    // Never reuse a deal number while clients can still have an earlier request in flight.
    const deals = { current: 0 };
    const boundary = createGameBoundary(io, gameState);
    const completion = createRoundCompletion(io, gameState, boundary, schedule);
    /** @type {import('./sockets/types.js').GameBoundary} */
    const run = (...args) => {
        boundary(...args);
        // Both normal departures and unexpected command faults can reset the room.
        if (gameState.finalMatchGraceDeadline === null) completion.cancel();
    };
    httpServer.on("close", completion.cancel);
    io.on("connection", (socket) => {
        logSocket("info", socket.id, "connection", "connected");
        registerJoinRoom(io, socket, gameState, run);
        registerReady(io, socket, gameState, run, deals, random, prepareDeck);
        registerTurns(io, socket, gameState, run, completion.start, random);
        registerMatching(io, socket, gameState, run, completion.finishIfReady, random);
        registerDisconnect(io, socket, gameState, run);

        socket.onAny((eventName, ...args) => {
            const outcome =
                socket.listenerCount(eventName) > 0 ? "received" : "unhandled";
            const hasAck = typeof args.at(-1) === "function";
            logSocket(
                outcome === "unhandled" ? "warn" : "info",
                socket.id,
                eventName,
                outcome,
                { hasAck },
            );
        });
    });

    return { httpServer, io, gameState };
}
