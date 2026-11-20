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

/** Build one shared room; injecting state keeps socket tests isolated.
 * @param {{ gameState?: import('./game/types.js').GameState, random?: () => number,
 * prepareDeck?: (cards: import('./game/types.js').Card[]) => void }} options
 */
export function createServer({ gameState = createGameState(), random = Math.random, prepareDeck } = {}) {
    const httpServer = createHttpServer();
    /** @type {import('./sockets/types.js').GameServer} */
    const io = new Server(httpServer);
    const run = createGameBoundary(io, gameState);
    io.on("connection", (socket) => {
        logSocket("info", socket.id, "connection", "connected");
        registerJoinRoom(io, socket, gameState, run);
        registerReady(io, socket, gameState, run, random, prepareDeck);
        registerTurns(io, socket, gameState, run, random);
        registerMatching(io, socket, gameState, run, random);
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
