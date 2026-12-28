// Resolve each hand slot from selector permissions and the local power selection.
import { allowsPowerTargetOwner, sameSlot } from '../game/powerPolicy.js';
import { usePowerSelection } from './usePowerSelection.js';

/** @typedef {import('../../../shared/protocol.js').HandSlotRef} HandSlotRef
 * @typedef {'replace' | 'peek' | 'finishPeek' | 'swap' | 'match' | 'give' | 'none'} HandAction
 * @typedef {{ kind: HandAction, enabled: boolean, selected: boolean, peeked: boolean,
 * label?: string, onAction?: () => void }} SlotInteraction
 * @typedef {{ identity: import('../../../shared/protocol.js').PlayerIdentity,
 * view: import('../game/gameSelectors.js').GameView, permissions: import('../game/gameSelectors.js').GamePermissions,
 * actions: ReturnType<typeof import('../game/useGameActions.js').useGameActions> }} BoardProps
 */

/** Keep the action and its handler together. Disabled slots expose no callback.
 * @param {BoardProps} options
 */
export function useBoardInteractions({ identity, view, permissions, actions }) {
  const { cards, turnPlayerId, drawnCard, powerPrompt: prompt, pendingRequest: request, handMode } = view;
  const ownerId = identity.playerId;
  const canChooseTargets = permissions.canChoosePowerTargets || permissions.canChoosePowerSwap;
  const selection = usePowerSelection({ prompt, policy: view.powerSelectionPolicy, turnPlayerId,
    drawnPlayerId: drawnCard?.playerId, canChooseTargets,
    pendingAction: request?.action, onChooseTargets: actions.choosePowerTargets });
  const focusAction = permissions.canGive ? 'give' : permissions.canFinishPowerPeek ? 'finishPeek'
    : canChooseTargets ? selection.policy?.kind : null;

  /** Resolve occupancy once. A temporary match face never makes an empty slot actionable.
   * @param {HandSlotRef} target
   */
  function resolveSlot(target) {
    const card = cards.find(item => sameSlot(item, target));
    const peek = view.powerPeekTargets.find(item => sameSlot(item, target));
    const flip = view.matchFlips.find(item => sameSlot(item.card, target));
    const interaction = interactionFor(target, Boolean(card), peek, Boolean(flip));
    return { card, peek, flip, interaction };
  }

  /** @param {HandSlotRef} target @param {boolean} occupied
   * @param {import('../../../shared/protocol.js').CardView | undefined} peek
   * @param {boolean} flipping @returns {SlotInteraction}
   */
  function interactionFor(target, occupied, peek, flipping) {
    const { playerId, handSlotId: slot } = target;
    const own = playerId === ownerId;
    const selected = selection.active ? selection.isSelected(target)
      : Boolean(request && (request.action === 'attemptMatch' || request.action === 'chooseCardToGive')
        && sameSlot(request.target, target));
    const idle = { kind: /** @type {const} */ ('none'), enabled: false, selected, peeked: Boolean(peek) };
    if (!occupied || !turnPlayerId) return idle;

    /** @param {HandAction} kind @param {string} label @param {boolean} enabled @param {() => void} run */
    function action(kind, label, enabled, run) {
      return { ...idle, kind, label, enabled, onAction: enabled ? run : undefined };
    }

    if (handMode === 'give') {
      return own ? action('give', `Give slot ${slot}`, permissions.canGive, () => actions.chooseCardToGive(target)) : idle;
    }
    if (permissions.canFinishPowerPeek) {
      return peek?.faceUp ? action('finishPeek', `Finish peek at slot ${slot}`, true, actions.finishPowerPeek) : idle;
    }
    const { policy } = selection;
    if (selection.active && policy) {
      if (!allowsPowerTargetOwner(policy, playerId, ownerId)) return idle;
      const label = policy.kind === 'swap' ? `Swap slot ${slot}` : `Peek at slot ${slot}`;
      return action(policy.kind, label, selection.canSelectTarget(target), () => selection.selectTarget(target));
    }
    if (handMode === 'replace') {
      return own ? action('replace', `Replace slot ${slot} with drawn card`, permissions.canReplace, () => actions.replaceHandCard(slot)) : idle;
    }
    if (handMode === 'match') {
      return action('match', `Match slot ${slot}`, permissions.canMatch && !flipping, () => actions.attemptMatch(target));
    }
    return idle;
  }

  return { resolveSlot, focusAction };
}
