// Advice is local to the viewer and independent of the brief seat marker.
import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getInstruction } from '../../src/advice/getActiveAdvice.js';
import { useAdvice } from '../../src/advice/useAdvice.js';

const offer = { power: 'selfPeek', stage: 'awaitingChoice' };
const match = (id, outcome = 'wrong', whoFlipped = 'p1') => ({ id, result: { outcome, whoFlipped } });
const initial = { playerId: 'p1', prompt: offer, gift: null, recipientName: '', feedback: null, warning: null, error: null };

afterEach(() => vi.useRealTimers());

it.each([
  ['selfPeek', 'one of your own cards', 'one of your cards to reveal'],
  ['opponentPeek', "one opponent's card", "one opponent's card to reveal"],
  ['blindSwap', 'two cards belonging', 'two cards belonging'],
  ['onePeekSwap', 'Peek at one card', 'one card from any hand'],
  ['twoPeekSwap', 'Peek at two cards', 'two different cards'],
])('selects the offer and target advice for %s', (power, offerText, targetText) => {
  const at = stage => getInstruction({ ...initial, prompt: { power, stage } });
  expect(at('awaitingChoice').message).toContain(offerText);
  expect(at('awaitingTargets').message).toContain(targetText);
  if (power === 'blindSwap') expect(at('awaitingPeekDone')).toBeNull();
  else expect(at('awaitingPeekDone').message).toBe(power === 'twoPeekSwap'
    ? 'Click either revealed card to finish your peek.'
    : 'Click the revealed card again to finish your peek.');
  if (power.endsWith('PeekSwap')) expect(at('awaitingSwap').message).toContain('different players');
});

function setup() {
  vi.useFakeTimers();
  return renderHook(props => useAdvice(props), { initialProps: initial, wrapper: StrictMode });
}

it('prioritizes the local gift and waits for settlement before restoring the offer', () => {
  const { result, rerender } = setup();
  const original = result.current.instruction;
  rerender({ ...initial, gift: 'awaitingGift', recipientName: 'Sam' });
  expect(result.current.instruction.message).toContain('Sam');
  rerender({ ...initial, gift: 'awaitingPenalty' });
  expect(result.current.instruction).toBeNull();
  rerender(initial);
  expect(result.current.instruction).toEqual(original);
});

it.each([
  ['wrong', 'penalty card'],
  ['sameRankNoEffect', 'already been matched'],
  ['ineligible', 'uncovered discard'],
])('only explains a local %s and times repeated events independently', (outcome, explanation) => {
  const { result, rerender, unmount } = setup();
  rerender({ ...initial, feedback: match(1, outcome, 'p2') });
  expect(result.current.temporary).toBeNull();
  rerender({ ...initial, feedback: match(2, 'won') });
  expect(result.current.temporary).toBeNull();
  rerender({ ...initial, feedback: match(3, outcome) });
  const first = result.current.temporary;
  expect(first.type).toBe('feedback');
  expect(first.message).toContain(explanation);
  act(() => vi.advanceTimersByTime(2000));
  const feedback = match(4, outcome);
  rerender({ ...initial, feedback });
  act(() => vi.advanceTimersByTime(1500));
  expect(result.current.temporary.message).toEqual(first.message);
  rerender({ ...initial, feedback: { ...feedback } });
  act(() => vi.advanceTimersByTime(1500));
  expect(result.current.temporary).toBeNull();
  rerender({ ...initial, feedback: match(5, outcome) });
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps instructions visible and never replays suppressed messages', () => {
  const { result, rerender } = setup();
  const warning = { cardCount: 8, maxCards: 8 };
  const error = { message: 'Retry' };
  rerender({ ...initial, warning, feedback: match(1) });
  expect(result.current.temporary.type).toBe('warning');
  rerender({ ...initial, warning, error });
  rerender({ ...initial, warning, error, feedback: match(2) });
  expect(result.current.temporary.message).toBe('Retry');
  expect(result.current.instruction).toBeTruthy();
  act(() => vi.advanceTimersByTime(6000));
  expect(result.current.temporary).toBeNull();
  rerender({ ...initial, warning, error: { ...error } });
  expect(result.current.temporary.message).toBe('Retry');
  rerender(initial);
  expect(result.current.temporary).toBeNull();
});

it('replaces feedback with a warning and clears the warning when the hand shrinks', () => {
  const { result, rerender } = setup();
  rerender({ ...initial, feedback: match(1) });
  act(() => vi.advanceTimersByTime(1000));
  rerender({ ...initial, warning: { cardCount: 8, maxCards: 8 } });
  act(() => vi.advanceTimersByTime(2000));
  expect(result.current.temporary.type).toBe('warning');
  rerender(initial);
  expect(result.current.temporary).toBeNull();
});
