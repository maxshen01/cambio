// Composes the memorization and playing board, artwork gate, and event-driven animations.
import { useEffect, useId, useRef } from 'react';
import { BoardAdvice } from '../advice/AdvicePanel.jsx';
import { PlayerHand } from './PlayerHand.jsx';
import { CardPiles } from './CardPiles.jsx';
import { GameControls } from './GameControls.jsx';
import { PowerControls } from './PowerControls.jsx';
import { getSeatPosition } from './seatPosition.js';
import { useCardArtwork } from '../cards/useCardArtwork.js';
import { useCardMovements } from '../cards/useCardMovements.js';
import { usePowerSelection } from './usePowerSelection.js';
import { allowsPowerTargetOwner } from '../game/powerPolicy.js';

/** @typedef {{ resolving: boolean, prompt: import('../game/gameClientState.js').PowerPrompt | null,
 * peekTargets: import('../../../shared/protocol.js').CardView[],
 * pendingAction: import('../game/gameClientState.js').PowerAction | null,
 * canUse: boolean, canChooseTargets: boolean, canSkip: boolean, canFinishPeek: boolean,
 * onUse: () => void,
 * onChooseTargets: (target: import('../../../shared/protocol.js').HandSlotRef | import('../../../shared/protocol.js').HandSlotRef[] | import('../../../shared/protocol.js').PlayerSwap) => void,
 * onSkip: () => void, onFinishPeek: () => void }} BoardPower */
/** @typedef {{ canMatch: boolean, canGive: boolean,
 * giftPrompt: { recipientPlayerId: string } | null, awaitingGiftPenalty: boolean,
 * request: import('../game/gameClientState.js').GameplayRequest | null,
 * flips: import('../game/gameClientState.js').MatchFlip[],
 * feedback: import('../game/gameClientState.js').GameClientState['matchFeedback'],
 * onMatch: (target: import('../../../shared/protocol.js').HandSlotRef) => void,
 * onGive: (target: import('../../../shared/protocol.js').HandSlotRef) => void }} BoardMatching */

/** Display recipient-authorized hands and actions; empty positions reserve invisible space.
 * @param {{ players: import('../../../shared/protocol.js').PlayerSummary[],
 * cards: import('../../../shared/protocol.js').CardView[],
 * identity: import('../../../shared/protocol.js').JoinAck,
 * turnPlayerId: string | null,
 * drawnCard: import('../../../shared/protocol.js').DrawnCardView | null,
 * discardTop: import('../../../shared/protocol.js').DiscardView | null,
 * movement: import('../game/gameClientState.js').GameClientState['movement'],
 * power?: BoardPower,
 * matching?: BoardMatching,
 * error?: import('../game/gameClientState.js').DisplayError | null,
 * warning?: import('../../../shared/protocol.js').HandLimitWarning | null,
 * canDraw: boolean, canDrawDiscard: boolean, canReplace: boolean, canDiscardDrawn: boolean,
 * onDraw: () => void, onDrawDiscard: () => void, onDiscard: () => void,
 * onSwap: (slot: import('../../../shared/protocol.js').HandSlotId) => void,
 * canReady: boolean, onReady: () => void }} props
 */
export function GameBoard({ players, cards, identity, turnPlayerId, drawnCard, discardTop, movement, power, matching,
  error = null, warning = null,
  canDraw, canDrawDiscard, canReplace, canDiscardDrawn, onDraw, onDrawDiscard, onDiscard, onSwap, canReady, onReady }) {
  const board = useRef(/** @type {HTMLElement | null} */ (null));
  const descriptionId = useId();
  const ownDrawn = drawnCard?.playerId === identity.playerId && turnPlayerId === identity.playerId;
  const giftPrompt = matching?.giftPrompt;
  const giving = Boolean(giftPrompt || matching?.awaitingGiftPenalty);
  const artwork = useCardArtwork([...cards, ...(drawnCard ? [drawnCard] : [])]);
  // A new discard may still be loading while a draw or mandatory gift is in progress.
  const discardArtwork = useCardArtwork(discardTop ? [{ faceUp: true, cardId: discardTop.cardId }] : []);
  const targets = power?.peekTargets ?? [];
  // Temporary hand artwork has its own gate; it must never blank an already decoded held card.
  const peekArtwork = useCardArtwork(targets);
  const matchArtwork = useCardArtwork(matching?.flips.map(flip => flip.card) ?? []);
  const displayedCards = cards.map(card => {
    const target = targets.find(target => target.playerId === card.playerId && target.handSlotId === card.handSlotId);
    return target && (!target.faceUp || peekArtwork.ready) ? target : card;
  });
  const prompt = ownDrawn ? power?.prompt ?? null : null;
  const finishing = prompt?.stage === 'awaitingPeekDone' && power?.canFinishPeek && !giving;
  useEffect(() => {
    if (finishing && artwork.ready) {
      const first = board.current?.querySelector('button[data-card-action="finishPeek"]:enabled');
      if (first instanceof HTMLButtonElement) first.focus();
    }
  }, [finishing, artwork.ready]);
  const selection = usePowerSelection({ prompt, cards, ownerId: identity.playerId, turnPlayerId,
    drawnPlayerId: drawnCard?.playerId, canChooseTargets: Boolean(power?.canChooseTargets),
    pendingAction: power?.pendingAction, onChooseTargets: power?.onChooseTargets });
  const selectionMode = selection.active;
  useEffect(() => {
    if (selectionMode && power?.canChooseTargets && artwork.ready) {
      const first = board.current?.querySelector('button[data-card-action="peek"]:enabled, button[data-card-action="swap"]:enabled');
      if (first instanceof HTMLButtonElement) first.focus();
    }
  }, [selectionMode, power?.canChooseTargets, artwork.ready]);
  useEffect(() => {
    if (giving && matching?.canGive && artwork.ready) {
      const first = board.current?.querySelector('button[data-card-action="give"]:enabled');
      if (first instanceof HTMLButtonElement) first.focus();
    }
  }, [giving, matching?.canGive, artwork.ready]);
  /** Resolve each hand's interaction without mixing power rules into JSX.
   * @param {string} playerId
   * @returns {import('./HandSlot.jsx').HandAction}
   */
  function handActionMode(playerId) {
    if (finishing) return 'finishPeek';
    if (selectionMode && selection.policy) {
      return allowsPowerTargetOwner(selection.policy, playerId, identity.playerId) ? selection.policy.kind : 'none';
    }
    if (power?.resolving) return 'none';
    if (giving) return playerId === identity.playerId ? 'give' : 'none';
    if (ownDrawn) return playerId === identity.playerId ? 'replace' : 'none';
    if (matching && discardTop && turnPlayerId) return 'match';
    return playerId === identity.playerId && !power?.resolving && turnPlayerId ? 'replace' : 'none';
  }
  /** @param {import('./HandSlot.jsx').HandAction} mode */
  function canAct(mode) {
    if (mode === 'finishPeek') return true;
    return mode === 'peek' || mode === 'swap' ? Boolean(power?.canChooseTargets)
      : mode === 'give' ? Boolean(matching?.canGive) : mode === 'match' ? Boolean(matching?.canMatch) : canReplace;
  }
  /** @param {string} playerId @param {import('../../../shared/protocol.js').HandSlotId} handSlotId */
  function actOnCard(playerId, handSlotId) {
    const mode = handActionMode(playerId);
    const target = { playerId, handSlotId };
    if (mode === 'finishPeek') {
      if (targets.some(card => card.faceUp && card.playerId === playerId && card.handSlotId === handSlotId)) {
        power?.onFinishPeek();
      }
    } else if (mode === 'peek' || mode === 'swap') selection.selectTarget(target);
    else if (mode === 'give') matching?.onGive(target);
    else if (mode === 'match') matching?.onMatch(target);
    else if (mode === 'replace') onSwap(handSlotId);
  }
  /** @param {string} playerId */
  function selectedSlots(playerId) {
    if (selectionMode) return selection.selectedSlotsFor(playerId);
    const request = matching?.request;
    return request?.target?.playerId === playerId && ['attemptMatch', 'chooseCardToGive'].includes(request.action) ? [request.target.handSlotId] : [];
  }
  const pilesReady = artwork.ready && discardArtwork.ready;
  const loading = !pilesReady || !peekArtwork.ready || !matchArtwork.ready;
  useCardMovements(board, movement, pilesReady, movement?.kind === 'powerSwap' && !drawnCard);
  const drawer = players.find(player => player.playerId === drawnCard?.playerId);
  return (
    <section ref={board} className="setup-board" aria-label={turnPlayerId ? 'Playing board' : 'Memorization board'} aria-busy={loading}>
      {loading && <div className="setup-artwork-status">
        {(artwork.failed || discardArtwork.failed || peekArtwork.failed || matchArtwork.failed) ? <>
          <p role="alert">Card images could not be loaded. Please try again.</p>
          <button type="button" onClick={() => { artwork.retry(); discardArtwork.retry(); peekArtwork.retry(); matchArtwork.retry(); }}>Retry card images</button>
        </> : <p role="status">Loading cards…</p>}
      </div>}
      <ol className="setup-players" aria-label="Players and hands">
        {players.map(player => (
          <PlayerHand key={player.playerId} player={player}
            cards={displayedCards.filter(card => card.playerId === player.playerId)}
            position={getSeatPosition(player.seatId, identity.seatId)}
            isCurrentTurn={player.playerId === turnPlayerId} showReadiness={!turnPlayerId}
            artworkReady={artwork.ready}
            actionMode={handActionMode(player.playerId)}
            canAct={canAct(handActionMode(player.playerId))}
            selectedSlots={selectedSlots(player.playerId)} peekTargets={targets} descriptionId={descriptionId}
            matchFlips={matching?.flips.filter(flip => flip.card.playerId === player.playerId)} matchArtworkReady={matchArtwork.ready}
            whoFlipped={matching?.feedback?.result.whoFlipped}
            selectionBlocked={selectionMode && selection.isHandBlocked(player.playerId)}
            onAction={slot => actOnCard(player.playerId, slot)} />
        ))}
      </ol>
      <CardPiles artworkReady={artwork.ready} drawnCard={drawnCard} discardTop={discardArtwork.ready ? discardTop : null}
        highlightDrawn={Boolean(prompt) && !giving}
        canUsePower={Boolean(power?.canUse)} onUsePower={power?.onUse}
        drawerName={drawer?.displayName} canDraw={canDraw} canDrawDiscard={canDrawDiscard} canDiscardDrawn={canDiscardDrawn}
        onDraw={onDraw} onDrawDiscard={onDrawDiscard} onDiscard={onDiscard} />
      {turnPlayerId && <BoardAdvice descriptionId={descriptionId} context={{
        playerId: identity.playerId, prompt: prompt?.stage === 'awaitingPeekDone' && !finishing ? null : prompt,
        error, warning, feedback: matching?.feedback ?? null,
        gift: giftPrompt ? 'awaitingGift' : matching?.awaitingGiftPenalty ? 'awaitingPenalty' : null,
        recipientName: players.find(player => player.playerId === giftPrompt?.recipientPlayerId)?.displayName ?? 'the matched player',
      }} />}
      {!giving && power && <PowerControls prompt={prompt} descriptionId={descriptionId}
        canUse={power.canUse && artwork.ready}
        canSkip={power.canSkip}
        onUse={power.onUse} onSkip={power.onSkip} />}
      <GameControls canReady={canReady && artwork.ready} onReady={onReady} />
    </section>
  );
}
