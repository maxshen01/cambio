// Public setup, turn, power, matching, and abort protocol; drawn cards have no hand-slot position.
/**
 * @typedef {1 | 2 | 3 | 4} SeatId
 * @typedef {{ playerId: string, displayName: string, seatId: SeatId, connected: boolean, isReady: boolean }} PlayerSummary
 * @typedef {{ players: PlayerSummary[] }} LobbyView
 * @typedef {({ reason: 'PLAYER_DISCONNECTED', playerId: string } | { reason: 'SERVER_ERROR', playerId?: never }) & { lobby: LobbyView }} GameAborted
 * @typedef {{ displayName: string }} JoinRequest
 * @typedef {{ playerId: string, seatId: SeatId }} JoinAck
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
 * @typedef {(DrawnCardView & { source: 'deck' | 'discard', placedHandSlotId?: never }) |
 *   { playerId: string, source: 'discard', faceUp: true, cardId: number, placedHandSlotId: HandSlotId }} CardDrawnNotice
 * @typedef {{ cards: CardView[] }} DealComplete
 * @typedef {{ peekTarget: HandSlotRef } | { peekTargets: HandSlotRef[] } | PlayerSwap} ChoosePowerTargetsRequest
 * @typedef {{ playerId: string }} PowerResolutionStarted
 * @typedef {{ power: 'selfPeek' | 'opponentPeek' | 'blindSwap' | 'onePeekSwap' | 'twoPeekSwap' }} PowerAvailable Owner-only offer after a powered deck draw, or after the legacy discard-start path.
 * @typedef {{ playerId: string, faceUp: true, cardId: number }} PowerCardRevealed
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
 * @typedef {'ALREADY_IN_ROOM' | 'INVALID_NAME' | 'GAME_ALREADY_STARTED' | 'ROOM_FULL' | 'NOT_IN_ROOM' | 'READY_NOT_AVAILABLE' | 'NOT_YOUR_TURN' | 'INVALID_DRAW_SOURCE' | 'DRAW_NOT_AVAILABLE' | 'DECK_EMPTY' | 'DISCARD_EMPTY' | 'MUST_SWAP_DISCARD_DRAW' | 'RESOLUTION_NOT_AVAILABLE' | 'NO_DRAWN_CARD' | 'INVALID_TARGET' | 'MATCH_RESOLVING' | 'MATCH_NOT_AVAILABLE' | 'INVALID_MATCH_TARGET' | 'GIFT_NOT_AVAILABLE' | 'INVALID_GIFT_TARGET' | 'POWER_NOT_AVAILABLE' | 'INVALID_POWER_ACTION' | 'INVALID_POWER_TARGET' | 'SWAP_NOT_ALLOWED' | 'INVALID_TARGET_COUNT'} LobbyErrorCode
 * @typedef {{ code: LobbyErrorCode, message: string }} LobbyError
 * @typedef {Object} ClientEvents
 * @property {(payload: JoinRequest, ack?: (identity: JoinAck) => void) => void} joinRoom
 * @property {(payload: Record<string, never>) => void} ready
 * @property {(payload: Record<string, never>) => void} unready
 * @property {(payload: DrawRequest) => void} drawCard
 * @property {(payload: Record<string, never>) => void} discardDrawnCard
 * @property {(payload: DrawnSwapRequest) => void} swapDrawnCard
 * @property {(payload: Record<string, never>) => void} usePower
 * @property {(payload: ChoosePowerTargetsRequest) => void} choosePowerTargets
 * @property {(payload: PlayerSwap) => void} choosePowerSwap
 * @property {(payload: Record<string, never>) => void} skipPower
 * @property {(payload: Record<string, never>) => void} finishPowerPeek
 * @property {(payload: MatchRequest) => void} attemptMatch
 * @property {(payload: GiftRequest) => void} chooseCardToGive
 * @typedef {Object} ServerEvents
 * @property {(payload: LobbyView) => void} playerJoined
 * @property {(payload: LobbyView) => void} playerDisconnected
 * @property {(payload: GameAborted) => void} gameAborted
 * @property {(payload: ReadyNotice) => void} playerReady
 * @property {(payload: ReadyNotice) => void} playerUnready
 * @property {(payload: DealComplete) => void} dealComplete
 * @property {(payload: TurnChanged) => void} turnChanged
 * @property {(payload: CardDrawnNotice) => void} cardDrawn
 * @property {(payload: DiscardPileUpdated) => void} discardPileUpdated
 * @property {(payload: CardSwapNotice) => void} cardSwapped
 * @property {(payload: PowerResolutionStarted) => void} powerResolutionStarted
 * @property {(payload: PowerAvailable) => void} powerAvailable
 * @property {(payload: PowerCardRevealed) => void} powerCardRevealed
 * @property {(payload: PowerPeekResult) => void} powerPeekResult
 * @property {(payload: HandSlotRef & { faceUp: true, cardId: number }) => void} flipCard
 * @property {(payload: Match) => void} matchResult
 * @property {(payload: CardGiven) => void} cardGiven
 * @property {(payload: PenaltyCardDrawn) => void} penaltyCardDrawn
 * @property {(payload: HandLimitWarning) => void} handLimitWarning
 * @property {(payload: LobbyError) => void} error
 */
export {};
