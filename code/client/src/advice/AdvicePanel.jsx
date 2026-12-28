// One instruction and one transient status share the board's advice area.
import { useAdvice } from './useAdvice.js';

/** Mount only during play so leaving a round also clears its notification timer.
 * @param {{ context: import('./adviceDefinitions.js').Context, descriptionId: string }} props
 */
export function BoardAdvice({ context, descriptionId }) {
  const advice = useAdvice(context);
  return <AdvicePanel {...advice} descriptionId={descriptionId} />;
}

/** @param {ReturnType<typeof useAdvice> & { descriptionId: string }} props */
function AdvicePanel({ instruction, temporary, descriptionId }) {
  if (!instruction && !temporary) return null;
  return <aside className="advice-panel" aria-label="Game advice">
    {instruction && <div role="status" aria-atomic="true">
      <strong>{instruction.title}</strong>
      <p id={descriptionId}>{instruction.message}</p>
    </div>}
    {temporary && <p className={`advice-panel__${temporary.type}`}
      role={temporary.type === 'feedback' ? 'status' : 'alert'}>{temporary.message}</p>}
  </aside>;
}
