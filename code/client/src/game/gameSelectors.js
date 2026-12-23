// Derives membership and action eligibility rather than storing duplicate flags.
import { getPowerDefinition } from './powerPolicy.js';
/** @typedef {import('./gameClientState.js').GameClientState} GameClientState */
/** Single eligibility calculation used by rendering and request guards.
 * @param {GameClientState} state
 */
export function selectGameClient(state) {
  const connected = state.connection === 'connected';
  const localPlayer = state.players.find(player => player.playerId === state.identity?.playerId);
  const joined = Boolean(state.identity && localPlayer);
  const allReady = state.players.filter(player => player.isReady).length === 4;
  const pending = state.joinPending || state.readyPending || state.pendingRequest !== null;
  const active = connected && joined && state.stage === 'active';
  const ownTurn = active && state.turnPlayerId === state.identity?.playerId;
  const ownDraw = ownTurn && state.drawnCard?.playerId === state.identity?.playerId;
  const turnAvailable = ownTurn && !pending && !state.pendingMatch && !state.awaitingTurn;
  const canDraw = turnAvailable && !state.drawnCard && !state.resolvingPower;
  const powerChoice = turnAvailable && ownDraw && state.drawnCard?.source === 'deck'
    && Boolean(state.powerPrompt);
  const definition = getPowerDefinition(state.powerPrompt?.power);
  const peekSwap = Boolean(definition?.postPeekSwap);
  const localGift = state.pendingMatch?.matcherPlayerId === state.identity?.playerId ? state.pendingMatch : null;
  const giftPrompt = localGift?.stage === 'awaitingGift' ? { recipientPlayerId: localGift.recipientPlayerId } : null;
  // Keep disabled controls in place during requests, even when the permission is temporarily false.
  const replacing = ownDraw && !state.resolvingPower;
  const matching = active && Boolean(state.discardTop) && !state.resolvingPower
    && state.drawnCard?.playerId !== state.identity?.playerId;
  const canReplace = turnAvailable && replacing;
  /** @type {'give' | 'replace' | 'match' | 'none'} */
  const handMode = localGift ? 'give' : replacing ? 'replace' : matching ? 'match' : 'none';
  return {
    view: {
      connected, connectionLost: state.connection === 'lost', localPlayer, joined, allReady,
      connectionStatus: selectConnectionStatus(state, joined),
      players: state.players, cards: state.cards, turnPlayerId: state.turnPlayerId,
      drawnCard: state.drawnCard, discardTop: state.discardTop, movement: state.movement,
      error: state.error, pendingRequest: state.pendingRequest, handMode,
      powerPrompt: ownDraw && !localGift ? state.powerPrompt : null,
      powerPeekTargets: state.pendingRequest?.action === 'finishPowerPeek' || state.powerPrompt?.stage === 'awaitingSwap' ? [] : state.powerPeekTargets,
      giftPrompt,
      awaitingGiftPenalty: localGift?.stage === 'awaitingPenalty',
      matchFlips: state.matchFlips,
      matchFeedback: state.matchFeedback,
      handLimitWarning: state.handLimitWarning,
    },
    permissions: {
      canJoin: connected && !pending && !state.identity,
      canReady: connected && joined && !pending && state.stage !== 'active'
        && (state.stage === 'memorization' ? !localPlayer?.isReady : (!localPlayer?.isReady || !allReady)),
      canRetry: state.connection === 'failed',
      canMatch: matching && !state.matchAttempted && !pending,
      canGive: active && Boolean(giftPrompt) && !pending,
      canDraw,
      canDrawDiscard: canDraw && state.discardTop !== null,
      canReplace,
      canDiscardDrawn: canReplace && state.drawnCard?.source === 'deck' && !state.powerPrompt,
      canUsePower: powerChoice && state.powerPrompt?.stage === 'awaitingChoice',
      canChoosePowerTargets: powerChoice && state.powerPrompt?.stage === 'awaitingTargets',
      canChoosePowerSwap: powerChoice && peekSwap && state.powerPrompt?.stage === 'awaitingSwap',
      canSkipPower: powerChoice && (state.powerPrompt?.stage === 'awaitingChoice' || state.powerPrompt?.stage === 'awaitingTargets'
        || peekSwap && state.powerPrompt?.stage === 'awaitingSwap'),
      canFinishPowerPeek: powerChoice && definition?.initial.kind === 'peek' && state.powerPrompt?.stage === 'viewingPeek',
    },
  };
}

/** Keep connection feedback independent of screen markup.
 * @param {GameClientState} state @param {boolean} joined
 */
function selectConnectionStatus(state, joined) {
  if (state.connection === 'lost') return state.error?.code === 'COMMAND_TIMEOUT' ? 'Request timed out' : 'Connection lost';
  if (state.connection === 'failed') return 'Connection failed';
  if (state.connection === 'connecting') return 'Connecting to server\u2026';
  if (!joined && (state.joinPending || state.identity)) return 'Joining lobby\u2026';
  return 'Connected';
}

/** @typedef {ReturnType<typeof selectGameClient>['view']} GameView */
/** @typedef {ReturnType<typeof selectGameClient>['permissions']} GamePermissions */
