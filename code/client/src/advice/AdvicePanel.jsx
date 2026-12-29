// One instruction and one transient status share the board's advice area.
import { useAdvice } from './useAdvice.js';

/** Mount only during play so leaving a round also clears its notification timer.
 * @param {{ context: import('./adviceDefinitions.js').Context, descriptionId: string }} props
 */
export function BoardAdvice({ context, descriptionId }) {
  const advice = useAdvice(context);
  const countdown = context.grace?.expired === false ? context.grace.durationMs : null;
  return <AdvicePanel {...advice} descriptionId={descriptionId} countdown={countdown} />;
}

/** @param {ReturnType<typeof useAdvice> & { descriptionId: string, countdown: number | null }} props */
function AdvicePanel({ instruction, temporary, descriptionId, countdown }) {
  if (!instruction && !temporary && !countdown) return null;
  return <aside className="advice-panel" aria-label="Game advice">
    {instruction && <div role="status" aria-atomic="true">
      <strong>{instruction.title}</strong>
      {instruction.message && <p id={descriptionId}>{instruction.message}</p>}
    </div>}
    {temporary && <p className={`advice-panel__${temporary.type}`}
      role={temporary.type === 'feedback' ? 'status' : 'alert'}>{temporary.message}</p>}
    {countdown && <div className="advice-panel__track">
      <div className="advice-panel__countdown" role="timer" aria-label="Final matching time remaining"
        style={{ animationDuration: `${countdown}ms` }} />
    </div>}
  </aside>;
}
