// Defines client display state and internal actions; authoritative game state stays on the server.
/**
 * @typedef {import('../../../shared/protocol.js').PlayerIdentity} Identity
 * @typedef {import('../../../shared/protocol.js').PlayerSummary} PlayerSummary
 * @typedef {import('../../../shared/protocol.js').GameError} GameError
 * @typedef {'connecting' | 'connected' | 'failed' | 'lost'} Connection
 * @typedef {{ code: 'CONNECTION_FAILED' | 'CONNECTION_LOST' | 'COMMAND_TIMEOUT', message: string } | GameError} DisplayError
 * @typedef {'usePower' | 'choosePowerTargets' | 'skipPower' | 'finishPowerPeek' | 'choosePowerSwap'} PowerAction
 * @typedef {{ power: import('../../../shared/powerDefinitions.js').Power, stage: 'awaitingChoice' | 'awaitingTargets' | 'viewingPeek' | 'awaitingSwap' }} PowerPrompt
 * @typedef {{ action: 'drawCard', source: 'deck' | 'discard' }
 * | { action: 'swapDrawnCard' | 'attemptMatch' | 'chooseCardToGive', target: import('../../../shared/protocol.js').HandSlotRef }
 * | { action: 'callCambio' | 'discardDrawnCard' | PowerAction }} GameplayRequest
 * @typedef {{ id: number, card: import('../../../shared/protocol.js').HandSlotRef & { faceUp: true, cardId: number } }} MatchFlip
 * @typedef {Object} GameClientState
 * @property {Connection} connection
 * @property {Identity | null} identity
 * @property {PlayerSummary[]} players
 * @property {number} dealId Last accepted deal on this connection, including cancelled deals.
 * @property {'waitingForPlayers' | 'memorization' | 'active' | 'finalRound' | 'roundOver'} stage
 * @property {import('../../../shared/protocol.js').RoundOverView | null} completedResult
 * @property {string | null} turnPlayerId
 * @property {string | null} cambioCalledBy
 * @property {import('../../../shared/protocol.js').HeldCardView | null} drawnCard
 * @property {import('../../../shared/protocol.js').DiscardView | null} discardTop
 * @property {boolean} awaitingExposedTop Automatic pickup completed before its pile update.
 * @property {boolean} awaitingTurn Resolution arrived; wait for the next turn or final grace.
 * @property {boolean} resolvingPower Public resolution interval, including before the private prompt.
 * @property {PowerPrompt | null} powerPrompt Owner-only offer before activation, then choices during resolution.
 * @property {import('../../../shared/protocol.js').CardView[]} powerPeekTargets Authorized buffer; use the selector for visibility while peek completion is pending.
 * @property {GameplayRequest | null} pendingRequest Gameplay command awaiting its own acknowledgement.
 * @property {{ durationMs: number, expired: boolean } | null} finalMatchGrace Advisory timing only.
 * @property {boolean} awaitingMatchEffect A final flip still needs its result or immediate penalty.
 * @property {boolean} matchAttempted Local allowance consumed since the last new discard.
 * @property {{ matcherPlayerId: string, recipientPlayerId: string, stage: 'awaitingGift' | 'awaitingPenalty' } | null} pendingMatch
 * @property {MatchFlip[]} matchFlips Temporary authorized faces, never baseline cards.
 * @property {number} matchFlipId Monotonic across resets to invalidate old expiration callbacks.
 * @property {number} matchFeedbackId Monotonic result marker ID independent of flip timers.
 * @property {{ id: number, result: import('../../../shared/protocol.js').Match } | null} matchFeedback
 * @property {import('../../../shared/protocol.js').HandLimitWarning | null} handLimitWarning
 * @property {number} movementId
 * @property {({ id: number, kind: 'draw', source: 'deck' | 'discard' } | { id: number, kind: 'discard' } | { id: number, kind: 'swap', target: import('../../../shared/protocol.js').HandSlotRef } | { id: number, kind: 'powerSwap', first: import('../../../shared/protocol.js').HandSlotRef, second: import('../../../shared/protocol.js').HandSlotRef }) | null} movement
 * @property {import('../../../shared/protocol.js').CardView[]} cards
 * @property {boolean} joinPending
 * @property {boolean} readyPending
 * @property {number} nameRevision Tracks edits so a late name rejection cannot overwrite newer input feedback.
 * @property {number | null} submittedNameRevision
 * @property {DisplayError | null} error
 * @typedef {{ type: 'connectionEstablished' | 'connectionFailed' | 'connectionLost' | 'connectionRetryStarted' | 'nameEdited' | 'joinRequested' | 'readyRequested' }
 * | { type: 'joinAcknowledged', identity: Identity }
 * | { type: 'playersReceived', players: PlayerSummary[] }
 * | { type: 'playerDepartureReceived', players: PlayerSummary[] }
 * | { type: 'gameAborted', notice: import('../../../shared/protocol.js').GameAborted }
 * | { type: 'dealReceived', dealId: number, cards: import('../../../shared/protocol.js').CardView[] }
 * | { type: 'readinessReceived', playerId: string, isReady: boolean }
 * | { type: 'turnChanged' | 'cambioCalled', playerId: string }
 * | { type: 'finalMatchGraceStarted', durationMs: number }
 * | { type: 'finalMatchGraceExpired' }
 * | { type: 'roundOver', result: import('../../../shared/protocol.js').RoundOverView }
 * | { type: 'drawnCardReceived', card: import('../../../shared/protocol.js').CardDrawnNotice }
 * | { type: 'discardPileReceived', top: import('../../../shared/protocol.js').DiscardView | null }
 * | { type: 'cardSwapReceived', notice: import('../../../shared/protocol.js').CardSwapNotice }
 * | { type: 'powerActivated', notice: import('../../../shared/protocol.js').PowerActivated }
 * | { type: 'powerPeekResult', notice: import('../../../shared/protocol.js').PowerPeekResult }
 * | { type: 'gameplayRequested', request: GameplayRequest }
 * | { type: 'matchFlipReceived', card: import('../../../shared/protocol.js').CardView }
 * | { type: 'matchResultReceived', notice: import('../../../shared/protocol.js').Match }
 * | { type: 'cardGivenReceived', notice: import('../../../shared/protocol.js').CardGiven }
 * | { type: 'penaltyCardReceived', notice: import('../../../shared/protocol.js').PenaltyCardDrawn }
 * | { type: 'handLimitWarningReceived', notice: import('../../../shared/protocol.js').HandLimitWarning }
 * | { type: 'matchRevealExpired', id: number }
 * | { type: 'matchFeedbackExpired', id: number }
 * | { type: 'matchingSessionEnded' }
 * | { type: 'commandTimedOut' }
 * | { type: 'sessionReplaced', connected: boolean }
 * | { type: 'commandAcknowledged', next?: 'turnComplete' | 'awaitingSwap' }
 * | { type: 'commandRejected', error: GameError }} GameClientAction
 */

/** @param {boolean} connected @returns {GameClientState} */
export function initialGameClientState(connected) {
  return {
    connection: connected ? 'connected' : 'connecting',
    identity: null,
    players: [],
    stage: 'waitingForPlayers',
    dealId: 0,
    completedResult: null,
    cards: [],
    turnPlayerId: null,
    cambioCalledBy: null,
    drawnCard: null,
    discardTop: null,
    joinPending: false,
    readyPending: false,
    awaitingExposedTop: false,
    awaitingTurn: false,
    resolvingPower: false,
    powerPrompt: null,
    powerPeekTargets: [],
    pendingRequest: null,
    finalMatchGrace: null,
    awaitingMatchEffect: false,
    matchAttempted: false,
    pendingMatch: null,
    matchFlips: [],
    matchFlipId: 0,
    matchFeedbackId: 0,
    matchFeedback: null,
    handLimitWarning: null,
    movement: null,
    movementId: 0,
    nameRevision: 0,
    submittedNameRevision: null,
    error: null,
  };
}

