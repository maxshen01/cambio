// Server settings are read at startup so tests can create rooms with independent defaults.
export const DEFAULT_FINAL_MATCH_GRACE_MS = 1000;

/** Parse the optional final matching duration in whole milliseconds.
 * @param {string | undefined} value
 */
export function parseFinalMatchGraceMs(value) {
  const input = value?.trim();
  if (!input) return DEFAULT_FINAL_MATCH_GRACE_MS;
  const duration = Number(input);
  if (!/^\d+$/.test(input) || !Number.isSafeInteger(duration) || duration <= 0) {
    throw new Error('FINAL_MATCH_GRACE_MS must be a positive integer in milliseconds.');
  }
  return duration;
}
