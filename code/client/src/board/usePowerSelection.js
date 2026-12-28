// Local power selections commit on the final valid click, with synchronous burst guards.
import { useEffect, useRef, useState } from 'react';
import { sameSlot } from '../game/powerPolicy.js';

/** @typedef {import('../../../shared/protocol.js').HandSlotRef} HandSlotRef */

/** Keep draft selection lifecycle separate from board layout and server-owned state.
 * @param {{ prompt: import('../game/gameClientState.js').PowerPrompt | null,
 * policy: import('../game/gameSelectors.js').GameView['powerSelectionPolicy'],
 * turnPlayerId: string | null, drawnPlayerId: string | undefined,
 * canChooseTargets: boolean, pendingAction: import('../game/gameClientState.js').GameplayRequest['action'] | null | undefined,
 * onChooseTargets: import('./useBoardInteractions.js').BoardProps['actions']['choosePowerTargets'] }} options
 */
export function usePowerSelection({ prompt, policy, turnPlayerId, drawnPlayerId,
  canChooseTargets, pendingAction, onChooseTargets }) {
  const [selectedTargets, setSelectedTargets] = useState(/** @type {HandSlotRef[]} */ ([]));
  const selection = useRef(selectedTargets);
  const submitting = useRef(false);
  const active = Boolean(policy && (prompt?.stage === 'awaitingTargets' || prompt?.stage === 'awaitingSwap'));

  useEffect(() => {
    selection.current = [];
    setSelectedTargets([]);
    submitting.current = false;
  }, [prompt, turnPlayerId, drawnPlayerId]);
  useEffect(() => {
    // Only finishing a target submission should clear a draft. Calling Cambio leaves it intact.
    if (submitting.current && pendingAction !== 'choosePowerTargets' && pendingAction !== 'choosePowerSwap') {
      selection.current = [];
      setSelectedTargets([]);
      submitting.current = false;
    }
  }, [pendingAction]);

  /** A two-card swap can add only a card from a different hand.
   * @param {string} playerId @param {HandSlotRef[]} targets
   */
  function isHandBlocked(playerId, targets) {
    return policy?.count === 2 && (targets.length === 2
      || policy.ownership === 'differentPlayers' && targets.some(target => target.playerId === playerId));
  }

  /** The board supplies occupied, permitted targets. Rapid clicks recheck the draft synchronously.
   * @param {HandSlotRef} target @param {HandSlotRef[]} [targets]
   */
  function canSelectTarget(target, targets = selectedTargets) {
    if (!active || !policy || !canChooseTargets) return false;
    return targets.some(previous => sameSlot(previous, target)) || !isHandBlocked(target.playerId, targets);
  }

  /** No socket effects run inside a state updater or effect.
   * @param {HandSlotRef} target
   */
  function selectTarget(target) {
    if (submitting.current || !canSelectTarget(target, selection.current) || !policy) return;
    const previous = selection.current;
    const next = previous.some(ref => sameSlot(ref, target))
      ? previous.filter(ref => !sameSlot(ref, target)) : [...previous, target];
    selection.current = next;
    setSelectedTargets(next);
    if (next.length !== policy.count) return;
    submitting.current = true;
    onChooseTargets(policy.kind === 'swap' ? { first: next[0], second: next[1] }
      : policy.payload === 'peekTargets' ? next : next[0]);
  }

  return {
    active, policy, selectTarget, canSelectTarget,
    /** @param {HandSlotRef} target */
    isSelected: target => selectedTargets.some(previous => sameSlot(previous, target)),
  };
}
