// Standings stay fixed while the table votes to play again.
import { ReadyButton } from './ReadyButton.jsx';
import { FinalCard } from '../cards/FinalCard.jsx';

/** @param {{ scoreboard: NonNullable<import('../game/gameSelectors.js').GameView['scoreboard']>,
 * localId: string, readyCount: number, isReady: boolean, canReady: boolean, onReady: () => void }} props */
export function Scoreboard({ scoreboard, localId, readyCount, isReady, canReady, onReady }) {
  const { announcement, winners, rows, caller } = scoreboard;
  return (
    <section className="scoreboard" aria-label="Game results" tabIndex={0}>
      <h2>{announcement}</h2>
      <div className="scoreboard__hands">
        {winners.map(({ playerId, displayName, hand }) => (
          <figure key={playerId} aria-label={`${displayName}’s winning hand`}>
            {winners.length > 1 && <figcaption>{displayName}</figcaption>}
            {hand.length === 0 ? <span>Empty hand</span> : hand.map(({ handSlotId, cardId }) =>
              <FinalCard key={handSlotId} cardId={cardId} />)}
          </figure>
        ))}
      </div>
      <table aria-label="Final standings">
        <thead>
          <tr><th scope="col">Place</th><th scope="col">Player</th><th scope="col">Cards</th><th scope="col">Score</th></tr>
        </thead>
        <tbody>
          {rows.map(({ playerId, place, displayName, winner, cardCount, score }) => (
            <tr key={playerId} className={winner ? 'scoreboard__winner' : undefined}>
              <td>{place}</td>
              <th scope="row">
                <bdi>{displayName}</bdi>{playerId === localId && ' (You)'}
                {winner && <> <span className="scoreboard__badge">Winner</span></>}
              </th>
              <td>{cardCount}</td>
              <td>{score}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p><strong>{caller}</strong> called Cambio</p>
      <div className="scoreboard__rematch">
        <span role="status">{readyCount}/4 ready</span>
        <ReadyButton isReady={isReady} canReady={canReady} onReady={onReady} />
      </div>
    </section>
  );
}
