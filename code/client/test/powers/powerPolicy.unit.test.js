// Public power rules must stay immutable across selections and games.
import { expect, it } from 'vitest';
import { getPowerDefinition, getPowerSelectionPolicy } from '../../src/game/powerPolicy.js';

it.each(['selfPeek', 'opponentPeek', 'blindSwap', 'onePeekSwap', 'twoPeekSwap'])(
  '%s exposes immutable target rules', power => {
    const definition = getPowerDefinition(power);
    expect(Object.isFrozen(definition)).toBe(true);
    expect(Object.isFrozen(definition.initial)).toBe(true);
    expect(() => { definition.initial.count = 3; }).toThrow(TypeError);
  },
);

it.each([['onePeekSwap', 1], ['twoPeekSwap', 2]])(
  '%s uses an array of %i peek targets before offering the Jack swap', (power, count) => {
    const initial = getPowerSelectionPolicy({ power, stage: 'awaitingTargets' });
    expect(initial).toMatchObject({ kind: 'peek', payload: 'peekTargets', count, ownership: 'any' });
    const swap = getPowerSelectionPolicy({ power, stage: 'awaitingSwap' });
    expect(swap).toEqual(getPowerDefinition('blindSwap').initial);
    expect(Object.isFrozen(swap)).toBe(true);
  },
);

it('does not treat inherited properties as powers', () => {
  expect(getPowerDefinition('constructor')).toBeNull();
});
