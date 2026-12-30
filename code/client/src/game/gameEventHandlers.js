// Translate server messages into local actions for one live socket subscription.
import { logClientEvent } from '../socket/log.js';
import { cancelAcknowledgement } from './sessionControl.js';

/** @typedef {object} Subscription
 * @property {import('./sessionControl.js').SessionControl} guard
 * @property {import('./sessionControl.js').ClientDispatch} dispatch
 * @property {number} generation
 * @property {Map<number, ReturnType<typeof setTimeout>>} matchTimers
 * @property {ReturnType<typeof setTimeout>} [feedbackTimer]
 * @property {ReturnType<typeof setTimeout>} [graceTimer]
 */

/** @param {Subscription} sub
 * @returns {Omit<import('../../../shared/protocol.js').ServerEvents, 'gameOver'> & {
 *   connect: () => void, connect_error: () => void, disconnect: () => void
 * }}
 */
export function createGameEventHandlers(sub) {
  return {
    connect: () => onConnect(sub),
    connect_error: () => onConnectError(sub),
    disconnect: () => onDisconnect(sub),

    playerJoined: lobby => onPlayers(sub, lobby),
    playerDisconnected: lobby => onDeparture(sub, lobby),
    gameAborted: notice => onAbort(sub, notice),
    playerReady: ({ playerId }) => onMark(sub, playerId, true),
    playerUnready: ({ playerId }) => onMark(sub, playerId, false),
    dealComplete: deal => onDeal(sub, deal),

    turnChanged: notice => onTurn(sub, notice),
    cambioCalled: notice => onCambioCalled(sub, notice),
    finalMatchGraceStarted: ({ durationMs }) => onFinalMatchGraceStarted(sub, durationMs),
    roundOver: result => onRoundOver(sub, result),
    cardDrawn: card => onDrawn(sub, card),
    discardPileUpdated: notice => onPile(sub, notice),
    cardSwapped: notice => onSwapped(sub, notice),
    powerActivated: notice => onPowerActivated(sub, notice),
    powerPeekResult: notice => onPowerPeek(sub, notice),

    flipCard: card => onMatchFlip(sub, card),
    matchResult: notice => onMatchResult(sub, notice),
    cardGiven: notice => onCardGiven(sub, notice),
    penaltyCardDrawn: notice => onPenalty(sub, notice),
    handLimitWarning: notice => onHandLimitWarning(sub, notice),
  };
}

/** Ignore callbacks left over from an earlier subscription.
 * @param {Subscription} sub
 */
function isCurrent({ guard, generation }) {
  return guard.active && !guard.lost && guard.generation === generation;
}

// Connection

/** @param {Subscription} sub */
function onConnect(sub) {
  const { guard } = sub;
  if (!isCurrent(sub)) return;
  guard.connecting = false;
  sub.dispatch({ type: 'connectionEstablished' });
  logClientEvent('connect', 'connected');
}

/** @param {Subscription} sub */
function onConnectError(sub) {
  const { guard } = sub;
  if (!isCurrent(sub)) return;
  guard.connecting = false;
  clearMatchTimers(sub);
  cancelAcknowledgement(guard);
  sub.dispatch({ type: 'connectionFailed' });
  logClientEvent('connect_error', 'failed');
}

/** @param {Subscription} sub */
function onDisconnect(sub) {
  const { guard } = sub;
  // A command timeout marks the session lost before disconnecting.
  if (guard.generation === sub.generation) clearMatchTimers(sub);
  if (!isCurrent(sub)) return;
  guard.lost = true;
  ++guard.generation;
  guard.connecting = false;
  cancelAcknowledgement(guard);
  sub.dispatch({ type: 'connectionLost' });
  logClientEvent('disconnect', 'lost');
}

// Lobby and setup

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').LobbyView} lobby */
function onPlayers(sub, lobby) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'playersReceived', players: lobby.players });
  logClientEvent('waitingForPlayers', 'received', { playerCount: lobby.players.length });
}

/** Departure updates connections during play and cancels setup before play.
 * @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').LobbyView} lobby */
function onDeparture(sub, lobby) {
  const { guard } = sub;
  if (!isCurrent(sub)) return;
  clearMatchTimers(sub);
  if (guard.state.stage === 'memorization') cancelAcknowledgement(guard);
  sub.dispatch({ type: 'playerDepartureReceived', players: lobby.players });
  logClientEvent('playerDisconnected', 'received', { playerCount: lobby.players.length });
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').GameAborted} notice */
function onAbort(sub, notice) {
  const { guard } = sub;
  if (!isCurrent(sub)) return;
  clearMatchTimers(sub);
  cancelAcknowledgement(guard);
  sub.dispatch({ type: 'gameAborted', notice });
  logClientEvent('gameAborted', 'received', { reason: notice.reason });
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').DealComplete} deal */
function onDeal(sub, deal) {
  const { guard } = sub;
  if (!isCurrent(sub)) return;
  const previous = guard.state;
  sub.dispatch({ type: 'dealReceived', dealId: deal.dealId, cards: deal.cards });
  if (previous === guard.state) return;
  clearMatchTimers(sub);
  if (!guard.state.readyPending) cancelAcknowledgement(guard);
  logClientEvent('dealComplete', 'received', { cardCount: deal.cards.length });
}

/** @param {Subscription} sub
 * @param {string} playerId @param {boolean} isReady */
function onMark(sub, playerId, isReady) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'readinessReceived', playerId, isReady });
  logClientEvent(isReady ? 'playerReady' : 'playerUnready', 'received');
}

// Turns and powers

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').TurnChanged} notice */
function onTurn(sub, { playerId }) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'turnChanged', playerId });
  logClientEvent('turnChanged', 'received');
}

/** @param {Subscription} sub
 * @param {{ playerId: string }} notice */
function onCambioCalled(sub, { playerId }) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'cambioCalled', playerId });
  logClientEvent('cambioCalled', 'received');
}

/** A duplicate notice must never restart the local window.
 * @param {Subscription} sub @param {number} durationMs
 */
function onFinalMatchGraceStarted(sub, durationMs) {
  if (!isCurrent(sub) || sub.guard.state.finalMatchGrace) return;
  sub.dispatch({ type: 'finalMatchGraceStarted', durationMs });
  const grace = sub.guard.state.finalMatchGrace;
  if (!grace) return;
  sub.graceTimer = setTimeout(() => {
    if (isCurrent(sub) && sub.guard.state.finalMatchGrace === grace) {
      sub.dispatch({ type: 'finalMatchGraceExpired' });
    }
  }, durationMs);
  logClientEvent('finalMatchGraceStarted', 'received', { durationMs });
}

/** Final settlement can precede the giver's command acknowledgement.
 * @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').RoundOverView} result */
function onRoundOver(sub, result) {
  if (!isCurrent(sub)) return;
  const previous = sub.guard.state;
  sub.dispatch({ type: 'roundOver', result });
  if (sub.guard.state === previous) return;
  clearMatchTimers(sub);
  cancelAcknowledgement(sub.guard);
  logClientEvent('roundOver', 'received');
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').CardDrawnNotice} card */
function onDrawn(sub, card) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'drawnCardReceived', card });
  logClientEvent('cardDrawn', 'received');
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').DiscardPileUpdated} notice */
function onPile(sub, { top }) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'discardPileReceived', top });
  logClientEvent('discardPileUpdated', 'received');
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').CardSwapNotice} notice */
function onSwapped(sub, notice) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'cardSwapReceived', notice });
  logClientEvent('cardSwapped', 'received');
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').PowerActivated} notice */
function onPowerActivated(sub, notice) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'powerActivated', notice });
  logClientEvent('powerActivated', 'received');
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').PowerPeekResult} notice */
function onPowerPeek(sub, notice) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'powerPeekResult', notice });
  logClientEvent('powerPeekResult', 'received');
}

// Matching

/** Match faces expire locally; results never wait for this timer.
 * @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').CardView} card
 */
function onMatchFlip(sub, card) {
  const { guard } = sub;
  if (!isCurrent(sub)) return;
  const previous = guard.state.matchFlipId;
  sub.dispatch({ type: 'matchFlipReceived', card });
  const id = guard.state.matchFlipId;
  if (id === previous) return;
  const timer = setTimeout(() => {
    sub.matchTimers.delete(id);
    if (isCurrent(sub)) sub.dispatch({ type: 'matchRevealExpired', id });
  }, 1000);
  sub.matchTimers.set(id, timer);
  logClientEvent('flipCard', 'received');
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').Match} notice */
function onMatchResult(sub, notice) {
  const { guard } = sub;
  if (!isCurrent(sub)) return;
  const previous = guard.state.matchFeedbackId;
  sub.dispatch({ type: 'matchResultReceived', notice });
  const id = guard.state.matchFeedbackId;
  if (id === previous) return;
  clearTimeout(sub.feedbackTimer);
  sub.feedbackTimer = setTimeout(() => {
    if (isCurrent(sub)) sub.dispatch({ type: 'matchFeedbackExpired', id });
  }, 1000);
  logClientEvent('matchResult', 'received', { outcome: notice.outcome });
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').CardGiven} notice */
function onCardGiven(sub, notice) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'cardGivenReceived', notice });
  logClientEvent('cardGiven', 'received');
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').PenaltyCardDrawn} notice */
function onPenalty(sub, notice) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'penaltyCardReceived', notice });
  logClientEvent('penaltyCardDrawn', 'received');
}

/** @param {Subscription} sub
 * @param {import('../../../shared/protocol.js').HandLimitWarning} notice */
function onHandLimitWarning(sub, notice) {
  if (!isCurrent(sub)) return;
  sub.dispatch({ type: 'handLimitWarningReceived', notice });
  logClientEvent('handLimitWarning', 'received');
}

/** @param {Subscription} sub */
export function clearMatchTimers(sub) {
  clearTimeout(sub.graceTimer);
  clearTimeout(sub.feedbackTimer);
  for (const timer of sub.matchTimers.values()) clearTimeout(timer);
  sub.matchTimers.clear();
}
