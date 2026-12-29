// Typed transport endpoints use the same public event shapes as the browser.
/**
 * @typedef {import('socket.io').Server<import('../../../shared/protocol.js').ClientEvents, import('../../../shared/protocol.js').ServerEvents>} GameServer
 * @typedef {import('socket.io').Socket<import('../../../shared/protocol.js').ClientEvents, import('../../../shared/protocol.js').ServerEvents>} GameSocket
 * @typedef {(error: import('../../../shared/protocol.js').GameError) => void} RejectCommand
 * @typedef {(source: { id: string }, event: string, action: () => void, reject?: RejectCommand) => void} GameBoundary
 */
export {};
