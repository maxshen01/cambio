// One stable hand position with recipient-authorized artwork and an explicit card action.
import { CARD_IMAGES, CARD_BACK_IMAGE } from '../../../shared/cardCatalog.js';
import { FINAL_FLIP_MS } from '../cards/useFinalReveal.js';
import { FinalCard } from '../cards/FinalCard.jsx';

/** @typedef {import('../../../shared/protocol.js').HandSlotRef & {
 * display: { faceUp: true, cardId: number } | { faceUp: false } | null,
 * ghost: boolean, flipId?: number, showFlip: boolean, revealing: boolean, finished: boolean,
 * interaction: import('./useBoardInteractions.js').SlotInteraction }} SlotView */

/** @param {{ view: SlotView, descriptionId: string }} props */
export function HandSlot({ view, descriptionId }) {
  const { playerId, handSlotId: slot, display, ghost, flipId, showFlip, interaction } = view;
  const image = view.finished && display?.faceUp ? <FinalCard cardId={display.cardId} slot={slot} />
    : display && <img key={flipId ?? 'baseline'}
    className={`setup-card${showFlip ? ' setup-card--match-flip' : ''}`} draggable={false}
    src={display.faceUp ? CARD_IMAGES[display.cardId] : CARD_BACK_IMAGE}
    alt={`${ghost ? 'Matched slot' : 'Slot'} ${slot}, face ${display.faceUp ? 'up' : 'down'}`} />;
  const { kind, enabled, selected, peeked, label, onAction } = interaction;
  return (
    <div className={`setup-hand__slot${selected ? ' setup-hand__slot--selected' : ''}${peeked ? ' setup-hand__slot--peeked' : ''}${kind === 'give' && enabled ? ' setup-hand__slot--giftable' : ''}${ghost ? ' setup-hand__slot--matched' : ''}`} aria-hidden={display || ghost ? undefined : true}
      data-player-id={playerId} data-slot={slot}
      style={{ gridColumn: Math.ceil(slot / 2), gridRow: slot % 2 === 1 ? 1 : 2 }}>
      {display && view.revealing ? (
        <div className="final-flip" style={{ animationDuration: `${FINAL_FLIP_MS}ms` }}>
          <img className="setup-card" src={CARD_BACK_IMAGE} alt="" draggable={false} />
          {image}
        </div>
      ) : display && kind !== 'none' ? <button key={kind === 'finishPeek' ? 'finish' : 'action'} type="button" className="card-action" disabled={!enabled}
        data-card-action={kind} aria-pressed={kind === 'peek' || kind === 'swap' ? selected : undefined}
        aria-label={label} aria-describedby={kind === 'finishPeek' ? descriptionId : undefined}
        onClick={onAction}>{image}</button> : image}
    </div>
  );
}
