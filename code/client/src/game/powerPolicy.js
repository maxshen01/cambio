// Apply shared power rules to client prompts and locally visible hand slots.
import { powerDefinitions } from '../../../shared/powerDefinitions.js';

/**
 * @typedef {import('../../../shared/powerDefinitions.js').Power} Power
 * @typedef {import('../../../shared/protocol.js').HandSlotRef} HandSlotRef
 * @typedef {import('./gameClientState.js').PowerPrompt} PowerPrompt
 * @typedef {import('../../../shared/powerDefinitions.js').SelectionPolicy & { protectedPlayerId?: string }} SelectionPolicy
 * @typedef {import('../../../shared/powerDefinitions.js').PowerDefinition} PowerDefinition
 */

/** Unknown powers never inherit another power's rules.
 * @param {string | null | undefined} power
 * @returns {PowerDefinition | null}
 */
export function getPowerDefinition(power) {
  return power && Object.hasOwn(powerDefinitions, power) ? powerDefinitions[/** @type {Power} */ (power)] : null;
}

/** Apply final-round protection only to swaps, keeping the shared definitions immutable.
 * @param {PowerPrompt | null | undefined} prompt
 * @param {string | null} [protectedPlayerId]
 * @returns {SelectionPolicy | null}
 */
export function getPowerSelectionPolicy(prompt, protectedPlayerId = null) {
  const definition = getPowerDefinition(prompt?.power);
  if (!definition) return null;
  const policy = prompt?.stage === 'awaitingSwap' ? definition.postPeekSwap : definition.initial;
  if (policy?.kind !== 'swap' || protectedPlayerId === null) return policy;
  return Object.freeze({ ...policy, protectedPlayerId });
}

/** Slot numbers are unique only within one player's hand.
 * @param {HandSlotRef} first @param {HandSlotRef} second
 */
export function sameSlot(first, second) {
  return first.playerId === second.playerId && first.handSlotId === second.handSlotId;
}

/** Ownership controls which hands offer power targets.
 * @param {SelectionPolicy} policy @param {string} playerId @param {string} ownerId
 */
export function allowsPowerTargetOwner(policy, playerId, ownerId) {
  if (policy.protectedPlayerId === playerId) return false;
  if (policy.ownership === 'self') return playerId === ownerId;
  if (policy.ownership === 'opponent') return playerId !== ownerId;
  return true;
}

/** Validate one candidate against current occupancy and ownership.
 * @param {SelectionPolicy} policy @param {HandSlotRef | null | undefined} target
 * @param {HandSlotRef[]} cards @param {string} ownerId
 */
export function isPowerTargetAllowed(policy, target, cards, ownerId) {
  return Boolean(target && allowsPowerTargetOwner(policy, target.playerId, ownerId)
    && cards.some(card => sameSlot(card, target)));
}

/** Complete selections are distinct, occupied, and obey the stage's ownership/swap policy.
 * @param {SelectionPolicy | null} policy @param {HandSlotRef[]} targets
 * @param {HandSlotRef[]} cards @param {string} ownerId
 */
export function isValidPowerSelection(policy, targets, cards, ownerId) {
  if (!policy || targets.length !== policy.count || !targets.every(target => isPowerTargetAllowed(policy, target, cards, ownerId))) return false;
  if (targets.some((target, index) => targets.slice(0, index).some(previous => sameSlot(previous, target)))) return false;
  return policy.ownership !== 'differentPlayers' || targets[0].playerId !== targets[1].playerId;
}
