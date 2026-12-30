// Reversible readiness before the first deal and between games.
/** @param {{ isReady: boolean, canReady: boolean, onReady: () => void }} props */
export function ReadyButton({ isReady, canReady, onReady }) {
  return (
    <button className="ready-button" type="button" disabled={!canReady} onClick={onReady}>
      {isReady ? 'Unready' : 'Ready Up'}
    </button>
  );
}
