// Authoritative model from Game Data Model.md; no game-state object is a public payload.
/**
 * @typedef {import('../../../shared/powerDefinitions.js').Power} Power
 * @typedef {'awaitingTargets' | 'viewingPeek' | 'awaitingSwap'} PowerStage
 * @typedef {{ power: Power, stage: PowerStage }} PendingPower
 * @typedef {0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13} Rank
 * @typedef {'clubs' | 'diamonds' | 'hearts' | 'spades' | 'joker'} Suit
 * @typedef {Object} Card
 * @property {number} cardId Image ID, shared by duplicate physical cards.
 * @property {Suit} suit Jokers share a suit; their black/red faces have distinct cardIds.
 * @property {Rank} rank
 * @property {Power | null} power
 * @typedef {{ handSlotId: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, card: Card }} HandSlot
 * @typedef {Object} Player
 * @property {string} id
 * @property {string} displayName
 * @property {import('../../../shared/protocol.js').SeatId} seatId
 * @property {HandSlot[]} hand
 * @property {Card | null} drawnCard Owned pending card, outside the hand; displayed in the shared area below the piles.
 * @property {'deck' | 'discard' | null} drawnFrom
 * @property {boolean} drawnCardRevealed
 * @property {number} score
 * @property {boolean} calledCambio
 * @property {boolean} connected
 * @property {boolean} isReady
 * @typedef {{ cards: Card[] }} Deck
 * @typedef {{ cards: Card[], topMatchStatus: 'eligible' | 'matched' | 'exposed' | null }} DiscardPile
 * @typedef {Object} GameState
 * @property {Player[]} players
 * @property {Deck} deck
 * @property {DiscardPile} discardPile
 * @property {string | null} turn
 * @property {'awaitingDraw' | 'awaitingDrawnCardResolution' | 'resolvingPower' | null} turnStep
 * @property {PendingPower | null} pendingPower Power identity and stage exist together during resolution.
 * @property {{ matcherPlayerId: string, recipientPlayerId: string, stage: 'awaitingGift' } | null} pendingMatch
 * @property {Set<string>} matchAttemptedBy Server-only accepted attempts since the most recent discard.
 * @property {'waitingForPlayers' | 'memorization' | 'active' | 'finalRound' | 'roundOver' | 'gameAborted'} phase
 * @property {string | null} cambioCalledBy
 * @property {number} finalMatchGraceMs Room duration in milliseconds.
 * @property {number | null} finalMatchGraceDeadline
 * @property {string[]} winners
 * @property {import('../../../shared/protocol.js').RoundOverView | null} completedResult Frozen independently of live seats.
 */
export {};
