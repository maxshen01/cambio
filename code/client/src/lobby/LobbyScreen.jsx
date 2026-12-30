// Composes the waiting-room seats and server-confirmed readiness control.
import { ReadyButton } from '../board/ReadyButton.jsx';
import { SeatList } from './SeatList.jsx';

/** @param {{ players: import('../../../shared/protocol.js').PlayerSummary[],
 * localSeatId?: import('../../../shared/protocol.js').SeatId,
 * readyCount: number, isReady: boolean, canReady: boolean, onReady: () => void }} props
 */
export function LobbyScreen({ players, localSeatId, readyCount, isReady, canReady, onReady }) {
  return (
    <div className="lobby__table">
      <SeatList players={players} localSeatId={localSeatId} />
      <span className="waiting-count" aria-live="polite">{readyCount}/4 ready</span>
      <ReadyButton isReady={isReady} canReady={canReady} onReady={onReady} />
    </div>
  );
}
