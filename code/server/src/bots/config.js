// Development-only seat configuration.

/** @param {string | undefined} value */
export function parseBotCount(value) {
  const input = value?.trim();
  if (!input) return 0;
  if (!/^[0-3]$/.test(input)) {
    throw new Error('BOT_COUNT must be a whole number from 0 to 3.');
  }
  return Number(input);
}
