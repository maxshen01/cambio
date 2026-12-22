// Readable game feedback outlives brief flip markers and never changes game state.
import { useCallback, useEffect, useRef, useState } from 'react';

/** @param {{ error: import('../game/gameClientState.js').DisplayError | null,
 * warning: import('../../../shared/protocol.js').HandLimitWarning | null,
 * feedback: import('../game/gameClientState.js').GameClientState['matchFeedback'],
 * giftRecipientId: string | undefined, players: import('../../../shared/protocol.js').PlayerSummary[] }} props */
export function GameToasts({ error, warning, feedback, giftRecipientId, players }) {
  const [toasts, setToasts] = useState(/** @type {{ id: number, kind: string, message: string, alert: boolean }[]} */ ([]));
  const sequence = useRef(0);
  const timers = useRef(/** @type {Map<number, ReturnType<typeof setTimeout>>} */ (new Map()));
  const dismiss = useCallback(/** @param {string} kind */ kind => {
    setToasts(previous => previous.filter(toast => toast.kind !== kind));
  }, []);
  const show = useCallback(/** @param {string} kind @param {string} message @param {boolean} [alert] */ (kind, message, alert = false) => {
    const id = ++sequence.current;
    setToasts(previous => [...previous.filter(toast => toast.kind !== kind), { id, kind, message, alert }]);
    timers.current.set(id, setTimeout(() => {
      timers.current.delete(id);
      setToasts(previous => previous.filter(toast => toast.id !== id));
    }, 6000));
  }, []);
  const name = (/** @type {string} */ id) => players.find(player => player.playerId === id)?.displayName ?? 'A player';
  useEffect(() => { if (error) show('error', error.message, true); else dismiss('error'); }, [error, show, dismiss]);
  useEffect(() => {
    if (warning) show('warning', 'You have eight cards. Another addition will disconnect you and abort the game.', true);
    else dismiss('warning');
  }, [warning, show, dismiss]);
  useEffect(() => {
    if (giftRecipientId) show('gift', `Give one of your cards to ${name(giftRecipientId)}.`);
    else dismiss('gift');
  }, [giftRecipientId, players, show, dismiss]);
  useEffect(() => {
    if (!feedback) return;
    const result = feedback.result;
    const who = name(result.whoFlipped);
    const message = result.outcome === 'wrong' ? `${who}'s match was incorrect. They receive a penalty card.`
      : result.outcome === 'ineligible' ? `${who} flipped against an exposed discard. No cards change.`
        : result.outcome === 'sameRankNoEffect' ? `${who} matched the rank, but this discard has already been matched.`
          : result.target.playerId === result.whoFlipped ? `${who} matched their own card.` : `${who} matched a card belonging to ${name(result.target.playerId)}.`;
    show('match', message);
  }, [feedback, players, show]);
  useEffect(() => {
    const activeTimers = timers.current;
    return () => { for (const timer of activeTimers.values()) clearTimeout(timer); activeTimers.clear(); };
  }, []);
  if (!toasts.length) return null;
  return <aside className="game-toasts" aria-label="Game feedback">
    {toasts.map(toast => <p key={toast.id} role={toast.alert ? 'alert' : 'status'} className={toast.alert ? 'game-toast game-toast--alert' : 'game-toast'}>{toast.message}</p>)}
  </aside>;
}
