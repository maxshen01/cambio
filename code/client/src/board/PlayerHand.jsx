// Renders a player's details and eight reserved card positions around the table.
import { HandSlot } from './HandSlot.jsx';

/** @type {import('../../../shared/protocol.js').HandSlotId[]} */
const handSlots = [1, 2, 3, 4, 5, 6, 7, 8];

/** @param {{ player: import('../../../shared/protocol.js').PlayerSummary,
 * cards: import('../../../shared/protocol.js').CardView[], position: string,
 * isCurrentTurn: boolean, showReadiness: boolean, artworkReady: boolean,
 * actionMode: import('./HandSlot.jsx').HandAction, canAct: boolean, selectionBlocked?: boolean,
 * matchFlips?: import('../game/gameClientState.js').MatchFlip[], matchArtworkReady?: boolean, whoFlipped?: string,
 * selectedSlots: import('../../../shared/protocol.js').HandSlotId[],
 * descriptionId?: string, peekTargets: import('../../../shared/protocol.js').CardView[],
 * onAction: (slot: import('../../../shared/protocol.js').HandSlotId) => void }} props
 */
export function PlayerHand({ player, cards, position, isCurrentTurn, showReadiness, artworkReady,
  actionMode, canAct, selectionBlocked = false, selectedSlots, peekTargets, descriptionId, onAction,
  matchFlips = [], matchArtworkReady = false, whoFlipped }) {
  return (
    <li className={`setup-player setup-player--${position}${isCurrentTurn ? ' setup-player--current' : ''}${whoFlipped === player.playerId ? ' setup-player--flipped' : ''}`}
      aria-label={`Seat ${player.seatId}`} aria-current={isCurrentTurn ? 'true' : undefined}>
      <div className="setup-player__details">
        <span className="seat__circle" aria-hidden="true" />
        <span className="seat__name">{player.displayName}</span>
        {showReadiness && <span className={`seat__readiness seat__readiness--${player.isReady ? 'ready' : 'waiting'}`}>
          <span className="visually-hidden">{player.isReady ? 'Ready' : 'Not ready'}</span>
        </span>}
        {isCurrentTurn && <span className="visually-hidden">Current turn</span>}
        {whoFlipped === player.playerId && <span className="visually-hidden">Attempted a match</span>}
      </div>
      <div className="setup-hand-frame">
        <div className="setup-hand">
          {handSlots.map(slot => {
            const target = peekTargets.find(card => card.playerId === player.playerId && card.handSlotId === slot);
            const mode = actionMode === 'finishPeek' && !target?.faceUp ? 'none' : actionMode;
            return (
              <HandSlot key={slot} playerId={player.playerId} slot={slot}
                card={cards.find(card => card.handSlotId === slot)} artworkReady={artworkReady}
                matchFlip={matchFlips.find(flip => flip.card.handSlotId === slot)} matchArtworkReady={matchArtworkReady}
                actionMode={mode} descriptionId={descriptionId}
                canAct={canAct && (!selectionBlocked || selectedSlots.includes(slot))} selected={selectedSlots.includes(slot)}
                peeked={Boolean(target)}
                onAction={onAction} />
            );
          })}
        </div>
      </div>
    </li>
  );
}
