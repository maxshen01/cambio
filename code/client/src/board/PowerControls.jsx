// Owner-only power actions, described by the board's current instruction.
import { useEffect, useRef } from 'react';
import { getPowerDefinition } from '../game/powerPolicy.js';

/** @param {{ prompt: import('../game/gameClientState.js').PowerPrompt | null,
 * descriptionId: string, canUse: boolean, canSkip: boolean, canDone: boolean,
 * onUse: () => void, onSkip: () => void, onDone: () => void }} props */
export function PowerControls({ prompt, descriptionId, canUse, canSkip, canDone, onUse, onSkip, onDone }) {
  const done = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const viewing = prompt?.stage === 'awaitingPeekDone';
  const selecting = prompt?.stage === 'awaitingTargets' || prompt?.stage === 'awaitingSwap';
  const definition = getPowerDefinition(prompt?.power);
  const opponent = definition?.initial.ownership === 'opponent';
  const blindSwap = definition?.initial.kind === 'swap';
  const peekSwap = Boolean(definition?.postPeekSwap);
  const label = peekSwap ? (definition?.initial.count === 2 ? 'Black king' : 'Black queen') : blindSwap ? 'Blind-swap' : opponent ? 'Opponent-peek' : 'Self-peek';
  useEffect(() => {
    if (viewing && canDone) done.current?.focus();
  }, [viewing, canDone]);
  if (!prompt) return null;
  return (
    <div className="power-controls" role="group" aria-label={`${label} actions`} aria-describedby={viewing ? undefined : descriptionId}>
      {viewing ? <button ref={done} type="button" disabled={!canDone} onClick={onDone}>Done</button> : <>
        {!selecting && <button type="button" disabled={!canUse} onClick={onUse}>Use</button>}
        <button type="button" disabled={!canSkip} onClick={onSkip}>Don't use</button>
      </>}
    </div>
  );
}
