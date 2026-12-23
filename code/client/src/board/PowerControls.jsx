// Owner-only power actions, described by the board's current instruction.
import { getPowerDefinition } from '../game/powerPolicy.js';

/** @param {{ prompt: import('../game/gameClientState.js').PowerPrompt | null,
 * descriptionId: string, canUse: boolean, canSkip: boolean,
 * onUse: () => void, onSkip: () => void }} props */
export function PowerControls({ prompt, descriptionId, canUse, canSkip, onUse, onSkip }) {
  if (!prompt || prompt.stage === 'awaitingPeekDone') return null;
  const selecting = prompt?.stage === 'awaitingTargets' || prompt?.stage === 'awaitingSwap';
  const definition = getPowerDefinition(prompt?.power);
  const opponent = definition?.initial.ownership === 'opponent';
  const blindSwap = definition?.initial.kind === 'swap';
  const peekSwap = Boolean(definition?.postPeekSwap);
  const label = peekSwap ? (definition?.initial.count === 2 ? 'Black king' : 'Black queen') : blindSwap ? 'Blind-swap' : opponent ? 'Opponent-peek' : 'Self-peek';
  return (
    <div className="power-controls" role="group" aria-label={`${label} actions`} aria-describedby={descriptionId}>
      {!selecting && <button type="button" disabled={!canUse} onClick={onUse}>Use</button>}
      <button type="button" disabled={!canSkip} onClick={onSkip}>Don't use</button>
    </div>
  );
}
