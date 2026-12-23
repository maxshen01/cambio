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
  const pending = state.joinPending || state.readyPending || state.turnPending || Boolean(state.gameplayRequest);
  const ownTurn = connected && joined && state.stage === 'active' && state.turnPlayerId === state.identity?.playerId
    && !pending && !state.pendingMatch && !state.awaitingTurn;
  const ownPendingCard = ownTurn && state.drawnCard?.playerId === state.identity?.playerId;
  const canReplace = ownPendingCard && !state.resolvingPower;
  const canDraw = ownTurn && !state.drawnCard && !state.resolvingPower;
  const powerChoice = ownPendingCard && state.drawnCard?.source === 'deck'
    && Boolean(state.powerPrompt);
  const definition = getPowerDefinition(state.powerPrompt?.power);
  const peekSwap = Boolean(definition?.postPeekSwap);
  const localGift = state.pendingMatch?.matcherPlayerId === state.identity?.playerId ? state.pendingMatch : null;
  const giftPrompt = localGift?.stage === 'awaitingGift' ? { recipientPlayerId: localGift.recipientPlayerId } : null;
  return {
    view: {
      connected, connectionLost: state.connection === 'lost', localPlayer, joined, allReady,
      connectionStatus: selectConnectionStatus(state, joined),
      powerPeekTargets: state.pendingPowerAction === 'finishPowerPeek' || state.powerPrompt?.stage === 'awaitingSwap' ? [] : state.powerPeekTargets,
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
      canMatch: connected && joined && state.stage === 'active' && Boolean(state.discardTop) && !state.resolvingPower
        && state.drawnCard?.playerId !== state.identity?.playerId && !state.matchAttempted
        && !pending,
      canGive: connected && joined && state.stage === 'active' && Boolean(giftPrompt)
        && !pending,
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
