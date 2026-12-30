// Composes joining, setup, turns, and the recipient-authorized peek UI.
import { JoinDialog } from './lobby/JoinDialog.jsx';
import { LobbyScreen } from './lobby/LobbyScreen.jsx';
import { GameBoard } from './board/GameBoard.jsx';
import { useGameClient } from './game/useGameClient.js';
import { useEffect } from 'react';
import { preloadCardArtwork } from './cards/cardArtwork.js';

/** Compose the current screen using state from this browser's socket connection.
 * @param {{ socket: import('./game/sessionControl.js').GameSocket }} props
 */
export function App({ socket }) {
  useEffect(() => { void preloadCardArtwork(); }, []);
  const { state, view, permissions, actions } = useGameClient(socket);
  const { identity, players, error, stage } = state;
  const { connectionLost, localPlayer, joined, connectionStatus } = view;
  const { canJoin, canReady, canRetry } = permissions;
  const { joinLobby, notifyNameChanged, toggleReady, retryConnection } = actions;
  const showJoinDialog = !joined;
  const title = stage === 'waitingForPlayers' ? 'Waiting for players' : 'Cambio';

  return (
    <main className="lobby">
      <div className={`lobby__content${stage !== 'waitingForPlayers' ? ' lobby__content--setup' : ''}`} inert={showJoinDialog ? true : undefined}>
        <h1 className="lobby__title" aria-live="polite">
          {view.callerName && !view.completedResult ? `${view.callerName} called Cambio` : title}
        </h1>
        {!showJoinDialog && !view.isPlaying && error && <p className="lobby__error" role="alert">{error.message}</p>}
        {stage !== 'waitingForPlayers' && identity ? (
          <GameBoard identity={identity} view={view} permissions={permissions} actions={actions} />
        ) : <LobbyScreen players={players} readyCount={view.readyCount} localSeatId={identity?.seatId}
          isReady={localPlayer?.isReady ?? false} canReady={canReady} onReady={toggleReady} />}
      </div>
      {showJoinDialog && <JoinDialog connectionStatus={connectionStatus} connectionLost={connectionLost}
        error={error} canJoin={canJoin} canRetry={canRetry} onJoin={joinLobby}
        onNameChange={notifyNameChanged} onRetry={retryConnection} />}
    </main>
  );
}
