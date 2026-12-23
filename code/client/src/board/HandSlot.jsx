// One stable hand position with recipient-authorized artwork and an explicit card action.
import { CARD_IMAGES, CARD_BACK_IMAGE } from '../../../shared/cardCatalog.js';
/** @typedef {'replace' | 'peek' | 'finishPeek' | 'swap' | 'match' | 'give' | 'none'} HandAction */

/** @param {{ playerId: string, slot: import('../../../shared/protocol.js').HandSlotId,
 * card: import('../../../shared/protocol.js').CardView | undefined,
 * artworkReady: boolean, actionMode: HandAction, canAct: boolean,
 * matchFlip?: import('../game/gameClientState.js').MatchFlip, matchArtworkReady?: boolean,
 * descriptionId?: string, selected: boolean, peeked: boolean,
 * onAction: (slot: import('../../../shared/protocol.js').HandSlotId) => void }} props
 */
export function HandSlot({ playerId, slot, card, artworkReady, actionMode, canAct, selected, peeked, descriptionId, onAction,
  matchFlip, matchArtworkReady = false }) {
  const revealed = matchFlip && matchArtworkReady ? matchFlip.card : card;
  const ghost = Boolean(!card && matchFlip);
  const display = revealed ?? (ghost ? { faceUp: false } : null);
  const image = display && artworkReady && <img key={matchFlip?.id ?? 'baseline'}
    className={`setup-card${matchFlip && matchArtworkReady ? ' setup-card--match-flip' : ''}`} draggable={false}
    src={display.faceUp ? CARD_IMAGES[display.cardId] : CARD_BACK_IMAGE}
    alt={`${ghost ? 'Matched slot' : 'Slot'} ${slot}, face ${display.faceUp ? 'up' : 'down'}`} />;
  const label = actionMode === 'finishPeek' ? `Finish peek at slot ${slot}`
    : actionMode === 'match' ? `Match slot ${slot}` : actionMode === 'give' ? `Give slot ${slot}`
    : actionMode === 'swap' ? `Swap slot ${slot}` : actionMode === 'peek' ? `Peek at slot ${slot}` : `Replace slot ${slot} with drawn card`;
  return (
    <div className={`setup-hand__slot${selected ? ' setup-hand__slot--selected' : ''}${peeked ? ' setup-hand__slot--peeked' : ''}${actionMode === 'give' && canAct && card ? ' setup-hand__slot--giftable' : ''}${ghost ? ' setup-hand__slot--matched' : ''}`} aria-hidden={display ? undefined : true}
      data-player-id={playerId} data-slot={slot}
      style={{ gridColumn: Math.ceil(slot / 2), gridRow: slot % 2 === 1 ? 1 : 2 }}>
      {artworkReady && (card && actionMode !== 'none' ? <button key={actionMode === 'finishPeek' ? 'finish' : 'action'} type="button" className="card-action" disabled={!canAct || actionMode === 'match' && Boolean(matchFlip)}
        data-card-action={actionMode} aria-pressed={actionMode === 'peek' || actionMode === 'swap' ? selected : undefined}
        aria-label={label} aria-describedby={actionMode === 'finishPeek' ? descriptionId : undefined}
        onClick={() => onAction(card.handSlotId)}>{image}</button> : image)}
    </div>
  );
}
