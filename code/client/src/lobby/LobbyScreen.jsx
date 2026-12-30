// Composes the waiting-room seats and server-confirmed readiness control.
import { ReadyButton } from '../board/ReadyButton.jsx';
import { SeatList } from './SeatList.jsx';

/** @param {{ players: import('../../../shared/protocol.js').PlayerSummary[],
 * localSeatId?: import('../../../shared/protocol.js').SeatId,
 * isReady: boolean, canReady: boolean, onReady: () => void }} props
 */
export function LobbyScreen({ players, localSeatId, isReady, canReady, onReady }) {
  return (
    <div className="lobby__table">
      <SeatList players={players} localSeatId={localSeatId} />
      <ReadyButton isReady={isReady} canReady={canReady} onReady={onReady} />
    </div>
  );
}
