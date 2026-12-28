// Resolve display text without changing game state or scheduling timers.
import { instructions, notifications } from './adviceDefinitions.js';
/** @typedef {import('./adviceDefinitions.js').Context} Context */

/** @param {import('./adviceDefinitions.js').Rule} rule @param {Context} context */
function text(rule, context) {
  return typeof rule.message === 'function' ? rule.message(context) : rule.message;
}

/** @param {Context} context */
export function getInstruction(context) {
  if (context.gift === 'awaitingPenalty') return null;
  const rule = instructions.find(entry => entry.when(context));
  return rule ? { id: rule.id, title: rule.title, message: text(rule, context) } : null;
}

/** Only newly received events compete for the temporary slot.
 * @param {Context} context
 */
export function getNotification(context) {
  const rule = notifications.find(entry => entry.when(context));
  return rule ? { id: rule.id, type: rule.type, duration: rule.duration, message: text(rule, context) } : null;
}
