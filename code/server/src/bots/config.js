// Shared development bot settings.
export const MEMORY_ACCURACY = 0.9;
export const TURN_DELAY = { min: 1500, max: 3000 };
export const DISCARD_THRESHOLD = 4;
export const UNKNOWN_CARD_VALUE = 6;

/** @param {string | undefined} value */
export function parseBotCount(value) {
  const input = value?.trim();
  if (!input) return 0;
  if (!/^[0-3]$/.test(input)) {
    throw new Error('BOT_COUNT must be a whole number from 0 to 3.');
  }
  return Number(input);
}
