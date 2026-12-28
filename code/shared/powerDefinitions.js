// Public targeting rules only. The server resolves slots and validates every request.
const swap = Object.freeze({ kind: 'swap', count: 2, ownership: 'differentPlayers' });

/** Simple peeks take a single slot and end when the peek closes.
 * @param {'self' | 'opponent'} ownership
 */
function singlePeek(ownership) {
  const initial = Object.freeze({ kind: 'peek', payload: 'peekTarget', count: 1, ownership });
  return Object.freeze({ initial, postPeekSwap: null });
}

/** Both black face cards use an array, including the queen's single target.
 * @param {1 | 2} count
 */
function peekThenSwap(count) {
  const initial = Object.freeze({ kind: 'peek', payload: 'peekTargets', count, ownership: 'any' });
  return Object.freeze({ initial, postPeekSwap: swap });
}

export const powerDefinitions = Object.freeze({
  selfPeek: singlePeek('self'),
  opponentPeek: singlePeek('opponent'),
  blindSwap: Object.freeze({ initial: swap, postPeekSwap: null }),
  onePeekSwap: peekThenSwap(1),
  twoPeekSwap: peekThenSwap(2),
});

/**
 * @typedef {keyof typeof powerDefinitions} Power
 * @typedef {typeof powerDefinitions[Power]} PowerDefinition
 * @typedef {PowerDefinition['initial']} SelectionPolicy
 * @typedef {Extract<SelectionPolicy, { kind: 'peek' }>} PeekPolicy
 * @typedef {typeof swap} SwapPolicy
 */
