// Pure, atomic transitions for the server-confirmed client view.
import { clearedPowerState } from './powerTransitions.js';
import { getPowerDefinition } from './powerPolicy.js';
import { clearedMatchingState, withoutSlotFlips } from './matchTransitions.js';
import { isPlayingStage } from './gameSelectors.js';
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
 * @param {number} dealId
 * @returns {GameClientState}
 */
export function applyDeal(state, cards, dealId) {
  if (!Number.isSafeInteger(dealId) || dealId <= state.dealId) return state;
  if (state.connection !== 'connected' || !state.identity || state.players.length !== 4
    || !state.players.some(player => player.playerId === state.identity?.playerId)) return state;
  return {
    ...state,
    stage: 'memorization',
    dealId,
    completedResult: null,
    cambioCalledBy: null,
    awaitingExposedTop: false,
    ...clearedMatchingState(),
    ...clearedPowerState(),
    players: state.players.map(player => ({ ...player, isReady: false })),
    cards: cards.map(card => ({ ...card })),
    turnPlayerId: null,
    drawnCard: null,
    discardTop: null,
    joinPending: false,
    pendingRequest: null,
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
  if (state.connection !== 'connected' || !state.identity || state.stage === 'waitingForPlayers' || state.stage === 'roundOver'
    || playerId === state.cambioCalledBy || (state.stage === 'finalRound' && state.turnPlayerId === null)
    || !state.players.some(player => player.playerId === playerId)) return state;
  return {
    ...state,
    stage: state.cambioCalledBy === null ? 'active' : 'finalRound',
    awaitingExposedTop: false,
    ...clearedPowerState(),
    turnPlayerId: playerId,
    cards: hideHandCards(state.cards),
    drawnCard: null,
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
  if (state.connection !== 'connected' || !isPlayingStage(state) || card.playerId !== state.turnPlayerId
    || state.resolvingPower || state.powerPrompt) return state;
  if (card.placedHandSlotId !== undefined) {
    const target = { playerId: card.playerId, handSlotId: card.placedHandSlotId };
    return {
      ...state,
      cards: [...state.cards, { ...target, faceUp: false }],
      matchFlips: withoutSlotFlips(state, [target]),
      drawnCard: null,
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
    awaitingTurn: false,
    error: null,
    movementId: state.movementId + 1,
    movement: { id: state.movementId + 1, kind: 'draw', source: card.source },
  };
}

/** An exposed-top update preserves a discard draw; completed resolutions await the next turn or grace.
 * @param {GameClientState} state
 * @param {DiscardView | null} top
 * @returns {GameClientState}
 */
export function resolveDiscard(state, top) {
  if (state.connection !== 'connected' || !isPlayingStage(state) || state.turnPlayerId === null) return state;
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
  if (state.connection !== 'connected' || !isPlayingStage(state) || state.turnPlayerId === null) return state;
  if (notice.kind === 'power') {
    if (!state.resolvingPower || !state.drawnCard?.faceUp || state.awaitingTurn) return state;
    const targets = [notice.first, notice.second];
    if (notice.first.playerId === notice.second.playerId || targets.some(target =>
      !state.cards.some(card => card.playerId === target.playerId && card.handSlotId === target.handSlotId))) return state;
    return {
      ...state,
      powerPrompt: null, powerPeekTargets: [],
      // Keep the held power and public resolution block until discardPileUpdated.
      awaitingTurn: true,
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
export function returnToWaitingTable(state, players) {
  return {
    ...state,
    players,
    stage: 'waitingForPlayers',
    completedResult: null,
    cambioCalledBy: null,
    awaitingExposedTop: false,
    ...clearedMatchingState(),
    ...clearedPowerState(),
    cards: [],
    turnPlayerId: null,
    drawnCard: null,
    discardTop: null,
    joinPending: false,
    readyPending: false,
    pendingRequest: null,
    awaitingTurn: false,
    movement: null,
    error: null,
  };
}

/** Replace all temporary hand information together, regardless of local grace timing.
 * @param {GameClientState} state
 * @param {import('../../../shared/protocol.js').RoundOverView} result
 * @returns {GameClientState}
 */
export function receiveRoundOver(state, result) {
  if (state.connection !== 'connected' || !state.identity || state.stage !== 'finalRound') return state;
  if (!isValidRoundResult(state, result)) return state;

  return {
    ...state,
    ...clearedMatchingState(),
    ...clearedPowerState(),
    stage: 'roundOver', completedResult: result,
    players: result.players.map(player => player.summary),
    cards: result.players.flatMap(player => player.hand),
    turnPlayerId: null, drawnCard: null, discardTop: null, movement: null,
    awaitingTurn: false, awaitingExposedTop: false, pendingRequest: null,
    readyPending: false, error: null,
  };
}

/** @param {GameClientState} state
 * @param {import('../../../shared/protocol.js').RoundOverView} result */
function isValidRoundResult(state, result) {
  if (result.phase !== 'roundOver' || result.cambioCalledBy !== state.cambioCalledBy) return false;
  if (result.players.length !== 4 || result.scores.length !== 4 || state.players.length !== 4) return false;
  if (!result.winners.length || !result.winners.every(id => state.players.some(player => player.playerId === id))) return false;

  return state.players.every(({ playerId, seatId }) => {
    const player = result.players.find(({ summary }) => summary.playerId === playerId && summary.seatId === seatId);
    const score = result.scores.find(entry => entry.playerId === playerId);
    if (!player || !score || score.cardCount !== player.hand.length) return false;
    return player.hand.every(card => card.faceUp && card.playerId === playerId);
  });
}

/** Connection loss is terminal and clears membership and private display state.
 * @param {GameClientState} state
 * @returns {GameClientState}
 */
export function clearDisconnectedSession(state) {
  return {
    ...returnToWaitingTable(state, []),
    connection: 'lost',
    identity: null,
    submittedNameRevision: null,
    error: { code: 'CONNECTION_LOST', message: 'Connection lost. Reload to rejoin.' },
  };
}

