// Renders a player's details and eight reserved card positions around the table.
import { HandSlot } from './HandSlot.jsx';

/** @type {import('../../../shared/protocol.js').HandSlotId[]} */
const handSlots = [1, 2, 3, 4, 5, 6, 7, 8];

/** @param {{ player: import('../../../shared/protocol.js').PlayerSummary,
 * occupant: import('../../../shared/protocol.js').PlayerSummary | undefined,
 * position: string, turnPlayerId: string | null, showReadiness: boolean, flipped: boolean, descriptionId: string,
 * slotFor: (target: import('../../../shared/protocol.js').HandSlotRef) => import('./HandSlot.jsx').SlotView }} props
 */
export function PlayerHand({ player, occupant, position, turnPlayerId, showReadiness, flipped, slotFor, descriptionId }) {
  const stillSeated = occupant?.playerId === player.playerId;
  const isCurrentTurn = player.playerId === turnPlayerId;
  return (
    <li className={`setup-player setup-player--${position}${isCurrentTurn ? ' setup-player--current' : ''}${flipped ? ' setup-player--flipped' : ''}`}
      aria-label={`Seat ${player.seatId}`} aria-current={isCurrentTurn ? 'true' : undefined}>
      <div className="setup-player__details">
        <span className="seat__circle" aria-hidden="true" />
        <span className="seat__name">{player.displayName}</span>
        {showReadiness && !stillSeated && <span className="seat__departure">Disconnected</span>}
        {showReadiness && occupant && (
          <span className="seat__occupant">
            {!stillSeated && <span className="seat__name"><bdi>{occupant.displayName}</bdi> joins next game</span>}
            <span className={`seat__readiness seat__readiness--${occupant.isReady ? 'ready' : 'waiting'}`}>
              <span className="visually-hidden">{occupant.isReady ? 'Ready' : 'Not ready'}</span>
            </span>
          </span>
        )}
        {isCurrentTurn && <span className="visually-hidden">Current turn</span>}
        {flipped && <span className="visually-hidden">Attempted a match</span>}
      </div>
      <div className="setup-hand-frame">
        <div className="setup-hand">
          {handSlots.map(slot => (
            <HandSlot key={slot} view={slotFor({ playerId: player.playerId, handSlotId: slot })} descriptionId={descriptionId} />
          ))}
        </div>
      </div>
    </li>
  );
}
