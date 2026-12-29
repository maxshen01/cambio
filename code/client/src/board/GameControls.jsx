// Keep both controls visible as setup and turn eligibility change.
/** @param {{ canReady: boolean, onReady: () => void, canCallCambio: boolean, onCallCambio: () => void }} props */
export function GameControls({ canReady, onReady, canCallCambio, onCallCambio }) {
  return (
    <div className="setup-controls">
      <button type="button" disabled={!canCallCambio} onClick={onCallCambio}>Call Cambio</button>
      <button type="button" disabled={!canReady} onClick={onReady}>Ready Up</button>
    </div>
  );
}
