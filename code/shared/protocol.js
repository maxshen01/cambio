// Public setup, gameplay, results and abort protocol; drawn cards have no hand-slot position.
/**
 * @typedef {1 | 2 | 3 | 4} SeatId
 * @typedef {{ playerId: string, displayName: string, seatId: SeatId, connected: boolean, isReady: boolean }} PlayerSummary
 * @typedef {{ players: PlayerSummary[] }} LobbyView
 * @typedef {({ reason: 'PLAYER_DISCONNECTED', playerId: string } | { reason: 'SERVER_ERROR', playerId?: never }) & { lobby: LobbyView }} GameAborted
 * @typedef {{ displayName: string }} JoinRequest
 * @typedef {{ playerId: string, seatId: SeatId }} PlayerIdentity
 * @typedef {Record<string, never> | { dealId: number }} ReadyRequest
 * @typedef {{ playerId: string }} ReadyNotice
 * @typedef {{ playerId: string }} TurnChanged
 * @typedef {{ source: 'deck' | 'discard' }} DrawRequest
 * @typedef {{ playerId: string, handSlotId: HandSlotId }} HandSlotRef
 * @typedef {{ target: HandSlotRef }} DrawnSwapRequest
 * @typedef {{ kind: 'drawn', target: HandSlotRef }} DrawnSwapNotice
 * @typedef {{ first: HandSlotRef, second: HandSlotRef }} PlayerSwap
 * @typedef {DrawnSwapNotice | (PlayerSwap & { kind: 'power' })} CardSwapNotice
 * @typedef {{ cardId: number }} DiscardView
 * @typedef {{ top: DiscardView | null }} DiscardPileUpdated
 * @typedef {1 | 2 | 3 | 4 | 5 | 6 | 7 | 8} HandSlotId
 * @typedef {{ playerId: string, handSlotId: HandSlotId } & ({ faceUp: true, cardId: number } | { faceUp: false, cardId?: never })} CardView
 * @typedef {{ playerId: string } & ({ faceUp: true, cardId: number } | { faceUp: false, cardId?: never })} DrawnCardView
 * @typedef {DrawnCardView & { source: 'deck' | 'discard' }} HeldCardView
 * @typedef {(HeldCardView & { availablePower: import('./powerDefinitions.js').Power | null, placedHandSlotId?: never }) |
 *   { playerId: string, source: 'discard', faceUp: true, cardId: number, availablePower: null, placedHandSlotId: HandSlotId }} CardDrawnNotice
 * @typedef {{ dealId: number, cards: CardView[] }} DealComplete
 * @typedef {{ playerId: string, score: number, cardCount: number }} PlayerScore
 * @typedef {Object} RoundOverView Final, public variant of GameStateView.
 * @property {'roundOver'} phase
 * @property {{ summary: PlayerSummary, hand: (HandSlotRef & { faceUp: true, cardId: number })[] }[]} players
 * @property {DiscardView | null} discardTop
 * @property {null} drawnCard
 * @property {null} drawnFrom
 * @property {null} turnPlayerId
 * @property {null} turnStep
 * @property {null} powerPrompt
 * @property {null} matchStage
 * @property {null} giftPrompt
 * @property {false} matchingAllowed
 * @property {false} finalMatchGraceActive
 * @property {string} cambioCalledBy
 * @property {PlayerScore[]} scores
 * @property {string[]} winners
 * @typedef {{ peekTarget: HandSlotRef } | { peekTargets: HandSlotRef[] } | PlayerSwap} ChoosePowerTargetsRequest
 * @typedef {{ playerId: string, cardId: number, power: import('./powerDefinitions.js').Power }} PowerActivated
 * @typedef {{ targets: CardView[] }} PowerPeekResult
 * @typedef {{ target: HandSlotRef }} MatchRequest
 * @typedef {{ target: HandSlotRef }} GiftRequest
 * @typedef {{ target: HandSlotRef, whoFlipped: string, giftRequired: boolean } & (
 *   { outcome: 'won', discardTop: DiscardView } |
 *   { outcome: 'sameRankNoEffect' | 'wrong' | 'ineligible', discardTop?: never }
 * )} Match
 * @typedef {HandSlotRef & { faceUp: false, cardId?: never }} FacedownCardView
 * @typedef {{ from: HandSlotRef, to: HandSlotRef, card: FacedownCardView }} CardGiven
 * @typedef {{ target: HandSlotRef, card: FacedownCardView }} PenaltyCardDrawn
 * @typedef {{ cardCount: 8, maxCards: 8 }} HandLimitWarning
 * @typedef {'ALREADY_IN_ROOM' | 'CAMBIO_ALREADY_CALLED' | 'CAMBIO_NOT_AVAILABLE' | 'INVALID_NAME' | 'GAME_ALREADY_STARTED' | 'ROOM_FULL' | 'NOT_IN_ROOM' | 'READY_NOT_AVAILABLE' | 'NOT_YOUR_TURN' | 'INVALID_DRAW_SOURCE' | 'INVALID_GAMEPLAY_PAYLOAD' | 'DRAW_NOT_AVAILABLE' | 'DECK_EMPTY' | 'DISCARD_EMPTY' | 'MUST_SWAP_DISCARD_DRAW' | 'POWER_CHOICE_REQUIRED' | 'RESOLUTION_NOT_AVAILABLE' | 'NO_DRAWN_CARD' | 'INVALID_TARGET' | 'MATCH_RESOLVING' | 'MATCH_NOT_AVAILABLE' | 'INVALID_MATCH_TARGET' | 'GIFT_NOT_AVAILABLE' | 'INVALID_GIFT_TARGET' | 'POWER_NOT_AVAILABLE' | 'INVALID_POWER_ACTION' | 'INVALID_POWER_TARGET' | 'SWAP_NOT_ALLOWED' | 'INVALID_TARGET_COUNT'} GameErrorCode
 * @typedef {{ code: GameErrorCode, message: string }} GameError
 * @typedef {{ ok: false, error: GameError }} CommandRejection
 * @typedef {{ ok: true } | CommandRejection} CommandAck
 * @typedef {({ ok: true } & PlayerIdentity) | CommandRejection} JoinAck
 * @typedef {{ ok: true, next: 'turnComplete' | 'awaitingSwap' } | CommandRejection} FinishPeekAck
 * @typedef {Object} SetupEvents
 * @property {(payload: JoinRequest, ack: (result: JoinAck) => void) => void} joinRoom
 * @property {(payload: ReadyRequest, ack: (result: CommandAck) => void) => void} ready
 * @property {(payload: Record<string, never>, ack: (result: CommandAck) => void) => void} unready
 * @typedef {Object} GameplayEvents
 * @property {(payload: Record<string, never>, ack: (result: CommandAck) => void) => void} callCambio
 * @property {(payload: DrawRequest, ack: (result: CommandAck) => void) => void} drawCard
 * @property {(payload: Record<string, never>, ack: (result: CommandAck) => void) => void} discardDrawnCard
 * @property {(payload: DrawnSwapRequest, ack: (result: CommandAck) => void) => void} swapDrawnCard
 * @property {(payload: Record<string, never>, ack: (result: CommandAck) => void) => void} usePower
 * @property {(payload: ChoosePowerTargetsRequest, ack: (result: CommandAck) => void) => void} choosePowerTargets
 * @property {(payload: PlayerSwap, ack: (result: CommandAck) => void) => void} choosePowerSwap
 * @property {(payload: Record<string, never>, ack: (result: CommandAck) => void) => void} skipPower
 * @property {(payload: Record<string, never>, ack: (result: FinishPeekAck) => void) => void} finishPowerPeek
 * @property {(payload: MatchRequest, ack: (result: CommandAck) => void) => void} attemptMatch
 * @property {(payload: GiftRequest, ack: (result: CommandAck) => void) => void} chooseCardToGive
 * @typedef {SetupEvents & GameplayEvents} ClientEvents
 * @typedef {Object} ServerEvents
 * @property {(payload: LobbyView) => void} playerJoined
 * @property {(payload: LobbyView) => void} playerDisconnected
 * @property {(payload: GameAborted) => void} gameAborted
 * @property {(payload: ReadyNotice) => void} playerReady
 * @property {(payload: ReadyNotice) => void} playerUnready
 * @property {(payload: DealComplete) => void} dealComplete
 * @property {(payload: TurnChanged) => void} turnChanged
 * @property {(payload: { playerId: string }) => void} cambioCalled
 * @property {(payload: { durationMs: number }) => void} finalMatchGraceStarted
 * @property {(payload: RoundOverView) => void} roundOver
 * @property {(payload: { winners: string[] }) => void} gameOver
 * @property {(payload: CardDrawnNotice) => void} cardDrawn
 * @property {(payload: DiscardPileUpdated) => void} discardPileUpdated
 * @property {(payload: CardSwapNotice) => void} cardSwapped
 * @property {(payload: PowerActivated) => void} powerActivated
 * @property {(payload: PowerPeekResult) => void} powerPeekResult
 * @property {(payload: HandSlotRef & { faceUp: true, cardId: number }) => void} flipCard
 * @property {(payload: Match) => void} matchResult
 * @property {(payload: CardGiven) => void} cardGiven
 * @property {(payload: PenaltyCardDrawn) => void} penaltyCardDrawn
 * @property {(payload: HandLimitWarning) => void} handLimitWarning
 */
export {};
