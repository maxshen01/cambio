// Pure, atomic transitions for the server-confirmed client view.
import { clearedPowerState } from './powerTransitions.js';
import { getPowerDefinition } from './powerPolicy.js';
import { clearedMatchingState, withoutSlotFlips } from './matchTransitions.js';
/** @typedef {import('./gameClientState.js').GameClientState} GameClientState */
/** @typedef {import('../../../shared/protocol.js').CardView} CardView */
/** @typedef {import('../../../shared/protocol.js').PlayerSummary} PlayerSummary */
/** @typedef {import('../../../shared/protocol.js').CardDrawnNotice} CardDrawnNotice */
/** @typedef {import('../../../shared/protocol.js').DiscardView} DiscardView */
/** @typedef {import('../../../shared/protocol.js').CardSwapNotice} CardSwapNotice */

/** Remove face identities rather than merely hiding their images.
 * @param {CardView[]} cards @returns {CardView[]}
 */
export function hideHandCards(cards) {
  return cards.map(hideHandCard);
}

/** @param {CardView} card @returns {CardView} */
function hideHandCard({ playerId, handSlotId }) {
  return { playerId, handSlotId, faceUp: false };
}

/** Copy the server-projected opening view; authorization belongs to the server.
 * @param {GameClientState} state
 * @param {CardView[]} cards
 * @returns {GameClientState}
 */
export function applyDeal(state, cards) {
  if (state.connection !== 'connected' || !state.identity || state.players.length !== 4
    || !state.players.some(player => player.playerId === state.identity?.playerId)) return state;
  return {
    ...state,
    stage: 'memorization',
    awaitingExposedTop: false,
    ...clearedMatchingState(),
    ...clearedPowerState(),
    players: state.players.map(player => ({ ...player, isReady: false })),
    cards: cards.map(card => ({ ...card })),
    turnPlayerId: null,
    drawnCard: null,
    discardTop: null,
    joinPending: false,
    readyPending: false,
    turnPending: false,
    awaitingTurn: false,
    movement: null,
    error: null,
  };
}

/** Only a confirmed local Ready removes this recipient's memorization faces.
 * @param {GameClientState} state
 * @param {string} playerId
 * @param {boolean} isReady
 * @returns {GameClientState}
 */
export function confirmReadiness(state, playerId, isReady) {
  if (state.connection !== 'connected') return state;
  if (state.stage === 'memorization' && !isReady) return state;
  const isLocalPlayer = playerId === state.identity?.playerId;
  const hideOpeningFaces = state.stage === 'memorization' && isReady && isLocalPlayer;
  return {
    ...state,
    players: state.players.map(player => player.playerId === playerId
      ? { ...player, isReady } : player),
    readyPending: isLocalPlayer ? false : state.readyPending,
    cards: hideOpeningFaces
      ? state.cards.map(card => card.playerId === playerId ? hideHandCard(card) : card)
      : state.cards,
  };
}

/** Start or advance a turn and discard temporary held and opening faces.
 * @param {GameClientState} state
 * @param {string} playerId
 * @returns {GameClientState}
 */
export function beginTurn(state, playerId) {
  if (state.connection !== 'connected' || !state.identity || state.stage === 'lobby'
    || !state.players.some(player => player.playerId === playerId)) return state;
  return {
    ...state,
    stage: 'active',
    awaitingExposedTop: false,
    ...clearedPowerState(),
    turnPlayerId: playerId,
    cards: hideHandCards(state.cards),
    drawnCard: null,
    readyPending: false,
    turnPending: false,
    awaitingTurn: false,
    movement: state.movement?.kind === 'draw' ? null : state.movement,
    error: null,
  };
}

/** Apply the held card and private offer together so a powered draw never enables direct discard.
 * @param {GameClientState} state
 * @param {CardDrawnNotice} card
 * @returns {GameClientState}
 */
export function receiveDrawnCard(state, card) {
  if (state.connection !== 'connected' || state.stage !== 'active' || card.playerId !== state.turnPlayerId
    || state.resolvingPower || state.powerPrompt) return state;
  if (card.placedHandSlotId !== undefined) {
    const target = { playerId: card.playerId, handSlotId: card.placedHandSlotId };
    return {
      ...state,
      cards: [...state.cards, { ...target, faceUp: false }],
      matchFlips: withoutSlotFlips(state, [target]),
      drawnCard: null,
      turnPending: false,
      awaitingTurn: true,
      awaitingExposedTop: true,
      movement: null,
      error: null,
    };
  }
  const drawnCard = card.faceUp
    ? { playerId: card.playerId, source: card.source, faceUp: /** @type {const} */ (true), cardId: card.cardId }
    : { playerId: card.playerId, source: card.source, faceUp: /** @type {const} */ (false) };
  const power = card.source === 'deck' && card.faceUp && card.playerId === state.identity?.playerId
    ? card.availablePower : null;
  return {
    ...state,
    drawnCard,
    powerPrompt: power && getPowerDefinition(power) ? { power, stage: 'awaitingChoice' } : null,
    turnPending: false,
    awaitingTurn: false,
    error: null,
    movementId: state.movementId + 1,
    movement: { id: state.movementId + 1, kind: 'draw', source: card.source },
  };
}

/** An exposed-top update preserves a discard draw; completed resolutions await turnChanged.
 * @param {GameClientState} state
 * @param {DiscardView | null} top
 * @returns {GameClientState}
 */
export function resolveDiscard(state, top) {
  if (state.connection !== 'connected' || state.stage !== 'active') return state;
  if (state.drawnCard?.source === 'discard' || state.awaitingExposedTop) {
    return { ...state, awaitingExposedTop: false, discardTop: top ? { cardId: top.cardId } : null };
  }
  return {
    ...state,
    discardTop: top ? { cardId: top.cardId } : null,
    matchAttempted: top ? false : state.matchAttempted,
    ...clearedPowerState(),
    drawnCard: null,
    awaitingTurn: true,
    movementId: state.movementId + 1,
    movement: state.movement?.kind === 'powerSwap' ? state.movement
      : state.movement?.kind === 'swap' ? { ...state.movement, id: state.movementId + 1 }
      : { id: state.movementId + 1, kind: 'discard' },
  };
}

/** Keep the replacement facedown; the following pile event supplies the displaced face.
 * @param {GameClientState} state
 * @param {CardSwapNotice} notice
 * @returns {GameClientState}
 */
export function resolveSwap(state, notice) {
  if (state.connection !== 'connected' || state.stage !== 'active') return state;
  if (notice.kind === 'power') {
    if (!state.resolvingPower || !state.drawnCard?.faceUp || state.awaitingTurn) return state;
    const targets = [notice.first, notice.second];
    if (notice.first.playerId === notice.second.playerId || targets.some(target =>
      !state.cards.some(card => card.playerId === target.playerId && card.handSlotId === target.handSlotId))) return state;
    return {
      ...state,
      powerPrompt: null, powerPeekTargets: [], pendingPowerAction: null,
      // Keep the held power and public resolution block until discardPileUpdated.
      turnPending: true, awaitingTurn: true,
      cards: state.cards.map(card => targets.some(target => card.playerId === target.playerId && card.handSlotId === target.handSlotId)
        ? hideHandCard(card) : card),
      matchFlips: withoutSlotFlips(state, targets),
      movementId: state.movementId + 1,
      movement: { id: state.movementId + 1, kind: 'powerSwap', first: { ...notice.first }, second: { ...notice.second } },
    };
  }
  const target = notice.target;
  return {
    ...state,
    ...clearedPowerState(),
    drawnCard: null,
    awaitingTurn: true,
    cards: state.cards.map(card => card.playerId === target.playerId && card.handSlotId === target.handSlotId
      ? hideHandCard(card) : card),
    matchFlips: withoutSlotFlips(state, [target]),
    movementId: state.movementId + 1,
    movement: { id: state.movementId + 1, kind: 'swap', target: { ...target } },
  };
}

/** A setup departure or abort clears the round and retains server-supplied lobby membership.
 * @param {GameClientState} state
 * @param {PlayerSummary[]} players
 * @returns {GameClientState}
 */
export function returnToLobby(state, players) {
  return {
    ...state,
    players,
    stage: 'lobby',
    awaitingExposedTop: false,
    ...clearedMatchingState(),
    ...clearedPowerState(),
    cards: [],
    turnPlayerId: null,
    drawnCard: null,
    discardTop: null,
    joinPending: false,
    readyPending: false,
    turnPending: false,
    awaitingTurn: false,
    movement: null,
    error: null,
  };
}

/** Connection loss is terminal and clears membership and private display state.
 * @param {GameClientState} state
 * @returns {GameClientState}
 */
export function clearDisconnectedSession(state) {
  return {
    ...returnToLobby(state, []),
    connection: 'lost',
    identity: null,
    submittedNameRevision: null,
    error: { code: 'CONNECTION_LOST', message: 'Connection lost. Reload to rejoin.' },
  };
}

