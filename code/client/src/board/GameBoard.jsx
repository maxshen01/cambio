// Composes the memorization and playing board, artwork gate, and event-driven animations.
import { useEffect, useId, useRef } from 'react';
import { BoardAdvice } from '../advice/AdvicePanel.jsx';
import { PlayerHand } from './PlayerHand.jsx';
import { CardPiles } from './CardPiles.jsx';
import { GameControls } from './GameControls.jsx';
import { Scoreboard } from './Scoreboard.jsx';
import { PowerControls } from './PowerControls.jsx';
import { getSeatPosition } from './seatPosition.js';
import { useCardArtwork } from '../cards/useCardArtwork.js';
import { useCardMovements } from '../cards/useCardMovements.js';
import { useFinalReveal } from '../cards/useFinalReveal.js';
import { useBoardInteractions } from './useBoardInteractions.js';

/** Compose the board from the selector's recipient view and command permissions.
 * @param {import('./useBoardInteractions.js').BoardProps} props
 */
export function GameBoard(props) {
  const { identity, view, permissions, actions } = props;
  const { players, cards, turnPlayerId, drawnCard, discardTop, movement, powerPrompt: prompt,
    powerPeekTargets: targets, matchFlips, matchFeedback, giftPrompt, awaitingGiftPenalty } = view;
  const { canDraw, canDrawDiscard, canDiscardDrawn, canReady, canUsePower, canSkipPower, canFinishPowerPeek } = permissions;
  const { resolveSlot, focusAction } = useBoardInteractions(props);
  const board = useRef(/** @type {HTMLElement | null} */ (null));
  const descriptionId = useId();
  const artwork = useCardArtwork([...cards, ...(drawnCard ? [drawnCard] : [])]);
  const finished = Boolean(view.completedResult);
  const reveal = useFinalReveal(view.completedResult, artwork.ready || artwork.failed);
  const scoreboard = reveal === 'complete' ? view.scoreboard : null;
  // A new discard may still be loading while a draw or mandatory gift is in progress.
  const discardArtwork = useCardArtwork(discardTop ? [{ faceUp: true, cardId: discardTop.cardId }] : []);
  // Temporary hand artwork has its own gate; it must never blank an already decoded held card.
  const peekArtwork = useCardArtwork(targets);
  const matchArtwork = useCardArtwork(matchFlips.map(flip => flip.card));

  /** Temporary artwork can replace a face but never creates an occupied slot.
   * @param {import('../../../shared/protocol.js').HandSlotRef} target
   * @returns {import('./HandSlot.jsx').SlotView}
   */
  function slotFor(target) {
    const { card, peek, flip, interaction } = resolveSlot(target);
    const ghost = Boolean(flip && !card);
    const baseline = card && peek && (!peek.faceUp || peekArtwork.ready) ? peek : card;
    const display = flip && matchArtwork.ready ? flip.card : baseline ?? (ghost ? { faceUp: false } : null);
    const loadingBack = finished && card ? { faceUp: /** @type {const} */ (false) } : null;
    return { ...target, display: artwork.ready || reveal ? display : loadingBack, ghost, finished, revealing: reveal === 'flipping',
      flipId: flip?.id, showFlip: Boolean(flip && matchArtwork.ready), interaction };
  }

  useEffect(() => {
    if (!focusAction || !artwork.ready) return;
    const first = board.current?.querySelector(`button[data-card-action="${focusAction}"]:enabled`);
    if (first instanceof HTMLButtonElement) first.focus();
  }, [focusAction, artwork.ready]);

  const pilesReady = artwork.ready && discardArtwork.ready;
  const loading = !pilesReady || !peekArtwork.ready || !matchArtwork.ready;
  useCardMovements(board, movement, pilesReady, movement?.kind === 'powerSwap' && !drawnCard);
  const drawer = players.find(player => player.playerId === drawnCard?.playerId);
  return (
    <section ref={board} className="setup-board" data-reveal={reveal ?? undefined}
      aria-label={finished ? 'Final hands' : view.isPlaying ? 'Playing board' : 'Memorization board'} aria-busy={loading && !scoreboard}>
      <span className="visually-hidden" aria-live="polite" aria-atomic="true">{scoreboard?.announcement}</span>
      {loading && (!finished || !reveal || scoreboard) && <div className="setup-artwork-status">
        {(artwork.failed || discardArtwork.failed || peekArtwork.failed || matchArtwork.failed) ? <>
          <p role="alert">Card images could not be loaded. Please try again.</p>
          <button type="button" onClick={() => { artwork.retry(); discardArtwork.retry(); peekArtwork.retry(); matchArtwork.retry(); }}>Retry card images</button>
        </> : <p role="status">Loading cards…</p>}
      </div>}
      <ol className="setup-players" aria-label="Players and hands">
        {view.boardSeats.map(({ player, occupant }) => (
          <PlayerHand key={player.playerId} player={player} occupant={occupant}
            showReadiness={!view.isPlaying && (!finished || Boolean(scoreboard))}
            position={getSeatPosition(player.seatId, identity.seatId)} turnPlayerId={turnPlayerId}
            slotFor={slotFor} descriptionId={descriptionId} flipped={matchFeedback?.result.whoFlipped === player.playerId} />
        ))}
      </ol>
      {scoreboard && <Scoreboard scoreboard={scoreboard} localId={identity.playerId}
        readyCount={view.readyCount} isReady={view.localPlayer?.isReady ?? false}
        canReady={canReady} onReady={actions.toggleReady} />}
      {!finished && <CardPiles artworkReady={artwork.ready} drawnCard={drawnCard} discardTop={discardArtwork.ready ? discardTop : null}
        highlightDrawn={Boolean(prompt)}
        canUsePower={canUsePower} onUsePower={actions.usePower}
        drawerName={drawer?.displayName} canDraw={canDraw} canDrawDiscard={canDrawDiscard} canDiscardDrawn={canDiscardDrawn}
        onDraw={actions.drawFromDeck} onDrawDiscard={actions.drawFromDiscard} onDiscard={actions.discardDrawnCard} />}
      {view.isPlaying && <BoardAdvice descriptionId={descriptionId} context={{
        playerId: identity.playerId, prompt: prompt?.stage === 'viewingPeek' && !canFinishPowerPeek ? null : prompt,
        error: view.error, warning: view.handLimitWarning, feedback: matchFeedback,
        grace: view.finalMatchGrace, settling: view.finalMatchSettling,
        attempted: view.matchAttempted, hasDiscard: Boolean(discardTop),
        gift: giftPrompt ? 'awaitingGift' : awaitingGiftPenalty ? 'awaitingPenalty' : null,
        recipientName: players.find(player => player.playerId === giftPrompt?.recipientPlayerId)?.displayName ?? 'the matched player',
      }} />}
      <PowerControls prompt={prompt} descriptionId={descriptionId}
        canUse={canUsePower && artwork.ready}
        canSkip={canSkipPower}
        onUse={actions.usePower} onSkip={actions.skipPower} />
      {!finished && <GameControls canReady={canReady && artwork.ready} onReady={actions.toggleReady}
        canCallCambio={permissions.canCallCambio} onCallCambio={actions.callCambio} />}
    </section>
  );
}
