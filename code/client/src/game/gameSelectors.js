// Derive the UI and command guards from the same snapshot of client state.
import { getPowerDefinition, getPowerSelectionPolicy } from './powerPolicy.js';

/** @typedef {import('./gameClientState.js').GameClientState} GameClientState */
/** @typedef {ReturnType<typeof selectGameContext>} GameContext */
/** @typedef {ReturnType<typeof selectGameClient>['view']} GameView */
/** @typedef {ReturnType<typeof selectGameClient>['permissions']} GamePermissions */

/** Gameplay continues through the final turns and grace, even when nobody holds a turn.
 * @param {GameClientState} state */
export function isPlayingStage(state) {
  return state.stage === 'active' || state.stage === 'finalRound';
}

/** @param {GameClientState} state */
export function selectGameClient(state) {
  const context = selectGameContext(state);
  return {
    view: selectGameView(state, context),
    permissions: selectPermissions(state, context),
  };
}

/** Facts shared by the view and permission checks.
 * @param {GameClientState} state
 */
function selectGameContext(state) {
  const playerId = state.identity?.playerId;
  const localPlayer = state.players.find(player => player.playerId === playerId);
  const isConnected = state.connection === 'connected';
  const hasJoined = Boolean(state.identity && localPlayer);
  const readyCount = state.players.filter(player => player.connected && player.isReady).length;
  const isPending = state.joinPending || state.readyPending || state.pendingRequest !== null;

  const isPlaying = isConnected && hasJoined && isPlayingStage(state);
  const isMyTurn = isPlaying && state.turnPlayerId === playerId;
  const hasMyDrawnCard = isMyTurn && state.drawnCard?.playerId === playerId;
  const ownsUnresolvedTurn = isMyTurn && !isPending && !state.awaitingTurn;
  const turnAvailable = ownsUnresolvedTurn && !state.pendingMatch;

  const localGift = state.pendingMatch?.matcherPlayerId === playerId ? state.pendingMatch : null;
  const isReplacing = hasMyDrawnCard && !state.resolvingPower;
  const matchWindowOpen = state.turnPlayerId !== null || state.finalMatchGrace?.expired === false;
  const isMatching = isPlaying && matchWindowOpen && Boolean(state.discardTop) && !state.resolvingPower
    && state.drawnCard?.playerId !== playerId;

  return {
    localPlayer, isConnected, hasJoined, readyCount, allReady: readyCount === 4, isPending,
    isPlaying, hasMyDrawnCard, ownsUnresolvedTurn, turnAvailable, localGift, isReplacing, isMatching,
  };
}

// View

/** @param {GameClientState} state @param {GameContext} context */
function selectGameView(state, context) {
  return {
    connected: context.isConnected,
    connectionLost: state.connection === 'lost',
    localPlayer: context.localPlayer,
    joined: context.hasJoined,
    isPlaying: context.isPlaying,
    allReady: context.allReady,
    readyCount: context.readyCount,
    connectionStatus: selectConnectionStatus(state, context.hasJoined),

    completedResult: state.completedResult,
    scoreboard: selectScoreboard(state.completedResult),
    players: state.players,
    boardSeats: selectBoardSeats(state),
    cards: state.cards,
    turnPlayerId: state.turnPlayerId,
    drawnCard: state.drawnCard,
    discardTop: state.discardTop,
    movement: state.movement,
    error: state.error,
    pendingRequest: state.pendingRequest,
    handMode: selectHandMode(context),
    ...selectCambioView(state),
    ...selectPowerView(state, context),
    ...selectMatchView(state, context),
  };
}

/** Hands belong to the original participants. Only readiness follows the current seat occupant.
 * @param {GameClientState} state */
function selectBoardSeats(state) {
  if (!state.completedResult) {
    return state.players.map(player => ({ player, occupant: player }));
  }
  return state.completedResult.players.map(({ summary }) => ({
    player: summary,
    occupant: state.players.find(player => player.seatId === summary.seatId),
  }));
}

/** Rank a copy for display. Only the server decides who won.
 * @param {GameClientState['completedResult']} result */
function selectScoreboard(result) {
  if (!result) return null;
  const totals = Object.fromEntries(result.scores.map(entry => [entry.playerId, entry]));
  const standings = result.players.map(({ summary, hand }) => {
    const { playerId, displayName, seatId } = summary;
    const { score, cardCount } = totals[playerId];
    return { playerId, displayName, seatId, hand, score, cardCount, winner: result.winners.includes(playerId) };
  }).sort((a, b) => a.score - b.score || a.cardCount - b.cardCount || a.seatId - b.seatId);

  let place = 0;
  const rows = standings.map((entry, index) => {
    const previous = standings[index - 1];
    if (!previous || previous.score !== entry.score || previous.cardCount !== entry.cardCount) place = index + 1;
    return { ...entry, place };
  });
  const winners = rows.filter(row => row.winner);
  const names = new Intl.ListFormat('en').format(winners.map(row => row.displayName));
  return {
    rows, winners, announcement: winners.length === 1 ? `${names} wins!` : `${names} share the win!`,
    caller: rows.find(row => row.playerId === result.cambioCalledBy)?.displayName,
  };
}

/** @param {GameClientState} state @param {boolean} joined */
function selectConnectionStatus(state, joined) {
  if (state.connection === 'lost') {
    if (state.error?.code === 'COMMAND_TIMEOUT') return 'Request timed out';
    return 'Connection lost';
  }
  if (state.connection === 'failed') return 'Connection failed';
  if (state.connection === 'connecting') return 'Connecting to server\u2026';
  if (!joined && (state.joinPending || state.identity)) return 'Joining table\u2026';
  return 'Connected';
}

/** Keep controls in place while a pending request temporarily disables them.
 * @param {GameContext} context
 * @returns {'give' | 'replace' | 'match' | 'none'}
 */
function selectHandMode(context) {
  if (context.localGift) return 'give';
  if (context.isReplacing) return 'replace';
  if (context.isMatching) return 'match';
  return 'none';
}

/** @param {GameClientState} state */
function selectCambioView(state) {
  const caller = state.players.find(player => player.playerId === state.cambioCalledBy);
  return { callerName: caller?.displayName };
}

/** @param {GameClientState} state @param {GameContext} context */
function selectPowerView(state, context) {
  const powerPrompt = context.hasMyDrawnCard && !context.localGift ? state.powerPrompt : null;
  const protectedPlayerId = state.stage === 'finalRound' ? state.cambioCalledBy : null;
  // Hide the peek while closing it, but retain the faces in state for a possible rejection.
  const hidePeek = state.pendingRequest?.action === 'finishPowerPeek'
    || state.powerPrompt?.stage === 'awaitingSwap';

  return {
    powerPrompt,
    powerSelectionPolicy: getPowerSelectionPolicy(powerPrompt, protectedPlayerId),
    powerPeekTargets: hidePeek ? [] : state.powerPeekTargets,
  };
}

/** @param {GameClientState} state @param {GameContext} context */
function selectMatchView(state, { localGift }) {
  return {
    finalMatchGrace: state.finalMatchGrace,
    finalMatchSettling: Boolean(state.pendingMatch || state.awaitingMatchEffect || state.pendingRequest?.action === 'attemptMatch'),
    matchAttempted: state.matchAttempted,
    giftPrompt: localGift?.stage === 'awaitingGift' ? { recipientPlayerId: localGift.recipientPlayerId } : null,
    awaitingGiftPenalty: localGift?.stage === 'awaitingPenalty',
    matchFlips: state.matchFlips,
    matchFeedback: state.matchFeedback,
    handLimitWarning: state.handLimitWarning,
  };
}

// Permissions

/** @param {GameClientState} state @param {GameContext} context */
function selectPermissions(state, context) {
  return {
    ...selectLobbyPermissions(state, context),
    ...selectMatchPermissions(state, context),
    ...selectTurnPermissions(state, context),
    ...selectCambioPermissions(state, context),
    ...selectPowerPermissions(state, context),
  };
}

/** @param {GameClientState} state @param {GameContext} context */
function selectLobbyPermissions(state, context) {
  return {
    canJoin: context.isConnected && !context.isPending && !state.identity,
    canReady: canToggleReady(state, context),
    canRetry: state.connection === 'failed',
  };
}

/** @param {GameClientState} state @param {GameContext} context */
function canToggleReady(state, context) {
  if (!context.isConnected || !context.hasJoined || context.isPending) return false;
  if (!context.localPlayer?.connected || context.allReady) return false;
  if (state.stage === 'memorization') return !context.localPlayer.isReady;
  return state.stage === 'waitingForPlayers' || state.stage === 'roundOver';
}

/** @param {GameClientState} state @param {GameContext} context */
function selectMatchPermissions(state, context) {
  return {
    canMatch: context.isMatching && !state.matchAttempted && !context.isPending,
    canGive: context.isPlaying && context.localGift?.stage === 'awaitingGift' && !context.isPending,
  };
}

/** @param {GameClientState} state @param {GameContext} context */
function selectTurnPermissions(state, context) {
  const canDraw = context.turnAvailable && !state.drawnCard && !state.resolvingPower;
  const canReplace = context.turnAvailable && context.isReplacing;

  return {
    canDraw,
    canDrawDiscard: canDraw && state.discardTop !== null,
    canReplace,
    canDiscardDrawn: canReplace && state.drawnCard?.source === 'deck' && !state.powerPrompt,
  };
}

/** Only the turn holder choosing their own gift may declare during settlement.
 * @param {GameClientState} state @param {GameContext} context */
function selectCambioPermissions(state, context) {
  const canCallCambio = state.stage === 'active' && context.ownsUnresolvedTurn && state.cambioCalledBy === null
    && (!state.pendingMatch || context.localGift?.stage === 'awaitingGift');
  return { canCallCambio };
}

/** @param {GameClientState} state @param {GameContext} context */
function selectPowerPermissions(state, context) {
  const stage = state.powerPrompt?.stage;
  const definition = getPowerDefinition(state.powerPrompt?.power);
  const canAct = context.turnAvailable && context.hasMyDrawnCard && state.drawnCard?.source === 'deck';

  const canUsePower = canAct && stage === 'awaitingChoice';
  const canChoosePowerTargets = canAct && stage === 'awaitingTargets';
  const canChoosePowerSwap = canAct && Boolean(definition?.postPeekSwap) && stage === 'awaitingSwap';

  return {
    canUsePower,
    canChoosePowerTargets,
    canChoosePowerSwap,
    canSkipPower: canUsePower || canChoosePowerTargets || canChoosePowerSwap,
    canFinishPowerPeek: canAct && definition?.initial.kind === 'peek' && stage === 'viewingPeek',
  };
}
