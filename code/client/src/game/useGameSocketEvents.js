// Owns the socket subscription lifetime and translates server events into state actions.
import { useEffect } from 'react';
import { logClientEvent } from '../socket/log.js';
import { clearActionRequests } from './sessionControl.js';

/** Subscribe once per socket; cleanup invalidates callbacks without closing the tab's socket.
 * @param {import('./sessionControl.js').GameSocket} socket
 * @param {import('./sessionControl.js').ClientDispatch} dispatch
 * @param {import('./sessionControl.js').SessionRef} session
 */
export function useGameSocketEvents(socket, dispatch, session) {
  useEffect(() => {
    const guard = session.current;
    guard.active = true;
    guard.socket = socket;
    const generation = ++guard.generation;
    const valid = () => guard.active && !guard.lost && guard.generation === generation;
    /** @type {Map<number, ReturnType<typeof setTimeout>>} */
    const matchTimers = new Map();
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let feedbackTimer;
    function clearMatchTimers() {
      clearTimeout(feedbackTimer);
      for (const timer of matchTimers.values()) clearTimeout(timer);
      matchTimers.clear();
    }
    function onConnect() {
      if (!valid()) return;
      guard.connecting = false;
      dispatch({ type: 'connectionEstablished' });
      logClientEvent('connect', 'connected');
    }
    function onConnectError() {
      if (!valid()) return;
      guard.connecting = false;
      clearMatchTimers();
      clearActionRequests(guard);
      dispatch({ type: 'connectionFailed' });
      logClientEvent('connect_error', 'failed');
    }
    function onDisconnect() {
      if (!valid()) return;
      guard.lost = true;
      clearMatchTimers();
      ++guard.generation;
      guard.connecting = false;
      clearActionRequests(guard);
      dispatch({ type: 'connectionLost' });
      logClientEvent('disconnect', 'lost');
    }
    /** @param {import('../../../shared/protocol.js').LobbyView} lobby */
    function onPlayers(lobby) {
      if (!valid()) return;
      dispatch({ type: 'playersReceived', players: lobby.players });
      logClientEvent('lobby', 'received', { playerCount: lobby.players.length });
    }
    /** Departure updates connections during play and cancels setup before play.
     * @param {import('../../../shared/protocol.js').LobbyView} lobby */
    function onDeparture(lobby) {
      if (!valid()) return;
      clearMatchTimers();
      clearActionRequests(guard);
      dispatch({ type: 'playerDepartureReceived', players: lobby.players });
      logClientEvent('playerDisconnected', 'received', { playerCount: lobby.players.length });
    }
    /** @param {import('../../../shared/protocol.js').GameAborted} notice */
    function onAbort(notice) {
      if (!valid()) return;
      clearMatchTimers();
      clearActionRequests(guard);
      dispatch({ type: 'gameAborted', notice });
      logClientEvent('gameAborted', 'received', { reason: notice.reason });
    }
    /** @param {import('../../../shared/protocol.js').DealComplete} deal */
    function onDeal(deal) {
      if (!valid()) return;
      clearMatchTimers();
      clearActionRequests(guard);
      dispatch({ type: 'dealReceived', cards: deal.cards });
      logClientEvent('dealComplete', 'received', { cardCount: deal.cards.length });
    }
    /** @param {string} playerId @param {boolean} isReady */
    function onMark(playerId, isReady) {
      if (!valid()) return;
      if (guard.readyPlayerId === playerId) guard.readyPlayerId = null;
      dispatch({ type: 'readinessReceived', playerId, isReady });
      logClientEvent(isReady ? 'playerReady' : 'playerUnready', 'received');
    }
    /** @param {import('../../../shared/protocol.js').ReadyNotice} notice */
    const onReady = ({ playerId }) => onMark(playerId, true);
    /** @param {import('../../../shared/protocol.js').ReadyNotice} notice */
    const onUnready = ({ playerId }) => onMark(playerId, false);
    /** @param {import('../../../shared/protocol.js').TurnChanged} notice */
    function onTurn({ playerId }) {
      if (!valid()) return;
      guard.readyPlayerId = null;
      dispatch({ type: 'turnChanged', playerId });
      logClientEvent('turnChanged', 'received');
    }
    /** @param {import('../../../shared/protocol.js').CardDrawnNotice} card */
    function onDrawn(card) {
      if (!valid()) return;
      dispatch({ type: 'drawnCardReceived', card });
      logClientEvent('cardDrawn', 'received');
    }
    /** @param {import('../../../shared/protocol.js').DiscardPileUpdated} notice */
    function onPile({ top }) {
      if (!valid()) return;
      dispatch({ type: 'discardPileReceived', top });
      logClientEvent('discardPileUpdated', 'received');
    }
    /** @param {import('../../../shared/protocol.js').CardSwapNotice} notice */
    function onSwapped(notice) {
      if (!valid()) return;
      dispatch({ type: 'cardSwapReceived', notice });
      logClientEvent('cardSwapped', 'received');
    }
    /** @param {import('../../../shared/protocol.js').PowerResolutionStarted} notice */
    function onPowerStarted(notice) {
      if (!valid()) return;
      dispatch({ type: 'powerResolutionStarted', notice });
      logClientEvent('powerResolutionStarted', 'received');
    }
    /** @param {import('../../../shared/protocol.js').PowerAvailable} notice */
    function onPowerAvailable(notice) {
      if (!valid()) return;
      dispatch({ type: 'powerAvailable', notice });
      logClientEvent('powerAvailable', 'received');
    }
    /** @param {import('../../../shared/protocol.js').PowerCardRevealed} card */
    function onPowerRevealed(card) {
      if (!valid()) return;
      dispatch({ type: 'powerCardRevealed', card });
      logClientEvent('powerCardRevealed', 'received');
    }
    /** @param {import('../../../shared/protocol.js').PowerPeekResult} notice */
    function onPowerPeek(notice) {
      if (!valid()) return;
      dispatch({ type: 'powerPeekResult', notice });
      logClientEvent('powerPeekResult', 'received');
    }
    /** Match faces expire locally; results never wait for this timer.
     * @param {import('../../../shared/protocol.js').CardView} card
     */
    function onMatchFlip(card) {
      if (!valid()) return;
      const previous = guard.state.matchFlipId;
      dispatch({ type: 'matchFlipReceived', card });
      const id = guard.state.matchFlipId;
      if (id === previous) return;
      const timer = setTimeout(() => {
        matchTimers.delete(id);
        if (valid()) dispatch({ type: 'matchRevealExpired', id });
      }, 1000);
      matchTimers.set(id, timer);
      logClientEvent('flipCard', 'received');
    }
    /** @param {import('../../../shared/protocol.js').Match} notice */
    function onMatchResult(notice) {
      if (!valid()) return;
      const previous = guard.state.matchFeedbackId;
      dispatch({ type: 'matchResultReceived', notice });
      const id = guard.state.matchFeedbackId;
      if (id === previous) return;
      clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(() => {
        if (valid()) dispatch({ type: 'matchFeedbackExpired', id });
      }, 1000);
      logClientEvent('matchResult', 'received', { outcome: notice.outcome });
    }
    /** @param {import('../../../shared/protocol.js').CardGiven} notice */
    function onCardGiven(notice) {
      if (!valid()) return;
      dispatch({ type: 'cardGivenReceived', notice });
      logClientEvent('cardGiven', 'received');
    }
    /** @param {import('../../../shared/protocol.js').PenaltyCardDrawn} notice */
    function onPenalty(notice) {
      if (!valid()) return;
      dispatch({ type: 'penaltyCardReceived', notice });
      logClientEvent('penaltyCardDrawn', 'received');
    }
    /** @param {import('../../../shared/protocol.js').HandLimitWarning} notice */
    function onHandLimitWarning(notice) {
      if (!valid()) return;
      dispatch({ type: 'handLimitWarningReceived', notice });
      logClientEvent('handLimitWarning', 'received');
    }
    /** @param {import('../../../shared/protocol.js').LobbyError} error */
    function onError(error) {
      if (!valid()) return;
      clearActionRequests(guard);
      dispatch({ type: 'serverErrorReceived', error });
      logClientEvent('error', 'received', { code: error.code });
    }
    socket.on('connect', onConnect);
    socket.on('connect_error', onConnectError);
    socket.on('disconnect', onDisconnect);
    socket.on('playerJoined', onPlayers);
    socket.on('playerDisconnected', onDeparture);
    socket.on('gameAborted', onAbort);
    socket.on('dealComplete', onDeal);
    socket.on('turnChanged', onTurn);
    socket.on('cardDrawn', onDrawn);
    socket.on('discardPileUpdated', onPile);
    socket.on('cardSwapped', onSwapped);
    socket.on('powerResolutionStarted', onPowerStarted);
    socket.on('powerAvailable', onPowerAvailable);
    socket.on('powerCardRevealed', onPowerRevealed);
    socket.on('powerPeekResult', onPowerPeek);
    socket.on('flipCard', onMatchFlip);
    socket.on('matchResult', onMatchResult);
    socket.on('cardGiven', onCardGiven);
    socket.on('penaltyCardDrawn', onPenalty);
    socket.on('handLimitWarning', onHandLimitWarning);
    socket.on('playerReady', onReady);
    socket.on('playerUnready', onUnready);
    socket.on('error', onError);
    if (socket.connected) onConnect();
    else if (!guard.lost && !guard.connecting) {
      guard.connecting = true;
      socket.connect();
    }
    return () => {
      guard.active = false;
      clearMatchTimers();
      clearActionRequests(guard);
      if (guard.state.matchFlips.length || guard.state.pendingMatch || guard.state.gameplayRequest
        || guard.state.matchFeedback || guard.state.handLimitWarning || guard.state.matchAttempted) {
        dispatch({ type: 'matchingSessionEnded' });
      }
      guard.socket = null;
      ++guard.generation;
      socket.off('connect', onConnect);
      socket.off('connect_error', onConnectError);
      socket.off('disconnect', onDisconnect);
      socket.off('playerJoined', onPlayers);
      socket.off('playerDisconnected', onDeparture);
      socket.off('gameAborted', onAbort);
      socket.off('dealComplete', onDeal);
      socket.off('turnChanged', onTurn);
      socket.off('cardDrawn', onDrawn);
      socket.off('discardPileUpdated', onPile);
      socket.off('cardSwapped', onSwapped);
      socket.off('powerResolutionStarted', onPowerStarted);
      socket.off('powerAvailable', onPowerAvailable);
      socket.off('powerCardRevealed', onPowerRevealed);
      socket.off('powerPeekResult', onPowerPeek);
      socket.off('flipCard', onMatchFlip);
      socket.off('matchResult', onMatchResult);
      socket.off('cardGiven', onCardGiven);
      socket.off('penaltyCardDrawn', onPenalty);
      socket.off('handLimitWarning', onHandLimitWarning);
      socket.off('playerReady', onReady);
      socket.off('playerUnready', onUnready);
      socket.off('error', onError);
    };
  }, [socket, dispatch, session]);
}
