// Exercise slot actions using the same permissions and private view as the board.
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useBoardInteractions } from '../../src/board/useBoardInteractions.js';
import { selectGameClient } from '../../src/game/gameSelectors.js';
import { activeClientState, activation } from '../helpers/powerClient.js';

const own = { playerId: 'p1', handSlotId: 1 };
const other = { playerId: 'p2', handSlotId: 1 };
const empty = { playerId: 'p1', handSlotId: 8 };
const gift = { matcherPlayerId: 'p1', recipientPlayerId: 'p2', stage: 'awaitingGift' };
const peek = { power: 'selfPeek', stage: 'viewingPeek' };
const revealed = { ...own, faceUp: true, cardId: 12 };
const viewing = { resolvingPower: true, powerPrompt: peek, powerPeekTargets: [revealed] };
const targeting = power => ({ resolvingPower: true, powerPrompt: { power, stage: 'awaitingTargets' } });

function board(overrides) {
  const cardId = overrides.resolvingPower || overrides.powerPrompt ? activation(overrides.powerPrompt?.power).cardId : 6;
  const drawnCard = { playerId: 'p1', source: 'deck', faceUp: true, cardId };
  const state = { ...activeClientState(), drawnCard, ...overrides };
  const actions = { replaceHandCard: vi.fn(), attemptMatch: vi.fn(), chooseCardToGive: vi.fn(),
    choosePowerTargets: vi.fn(), finishPowerPeek: vi.fn() };
  const props = { identity: state.identity, ...selectGameClient(state), actions };
  const { result } = renderHook(() => useBoardInteractions(props));
  return { slot: target => result.current.resolveSlot(target).interaction, actions };
}

it.each([
  ['replace', {}, own, 'Replace slot 1 with drawn card', [1]],
  ['match', { drawnCard: null }, other, 'Match slot 1', [other]],
  ['give', { pendingMatch: gift, drawnCard: null }, own, 'Give slot 1', [own]],
  // Defensive priority check if an obsolete offer is still present during a gift.
  ['give', { pendingMatch: gift, powerPrompt: { power: 'selfPeek', stage: 'awaitingChoice' } }, own, 'Give slot 1', [own]],
  ['peek', targeting('selfPeek'), own, 'Peek at slot 1', [own]],
  ['peek', targeting('opponentPeek'), other, 'Peek at slot 1', [other]],
  ['finishPeek', viewing, own, 'Finish peek at slot 1', []],
])('routes %s only to its intended handler', (kind, state, target, label, args) => {
  const { slot, actions } = board(state);
  const interaction = slot(target);
  expect(interaction).toMatchObject({ kind, label, enabled: true, selected: false, peeked: kind === 'finishPeek' });
  act(() => interaction.onAction());
  const handlers = { peek: actions.choosePowerTargets, replace: actions.replaceHandCard, match: actions.attemptMatch,
    give: actions.chooseCardToGive, finishPeek: actions.finishPowerPeek };
  expect(handlers[kind]).toHaveBeenCalledWith(...args);
  expect(Object.values(actions).flatMap(action => action.mock.calls)).toHaveLength(1);
  expect(slot(empty)).toMatchObject({ kind: 'none', enabled: false });
});

it.each([
  ['opponent replacement', {}, other],
  ['opponent gift', { pendingMatch: gift, drawnCard: null }, other],
  ['gift awaiting penalty', { drawnCard: null, pendingMatch: { ...gift, stage: 'awaitingPenalty' } }, own],
  ['self-only power on opponent', targeting('selfPeek'), other],
  ['opponent-only power on self', targeting('opponentPeek'), own],
  ['unrelated peek slot', viewing, { ...own, handSlotId: 2 }],
  ['no draw or discard', { drawnCard: null, discardTop: null }, own],
  ['temporary flip', { drawnCard: null, matchFlips: [{ id: 1, card: revealed }] }, own],
  ['removed card', { drawnCard: null, cards: [], matchFlips: [{ id: 1, card: revealed }] }, own],
  ['pending replacement', { pendingRequest: { action: 'swapDrawnCard', target: own } }, own],
])('exposes no callback for %s', (_name, state, target) => {
  const { slot } = board(state);
  expect(slot(target).enabled).toBe(false);
  expect(slot(target).onAction).toBeUndefined();
});

it('outlines a peek for observers without exposing a face or a completion action', () => {
  const { slot } = board({ identity: activeClientState('p2').identity, resolvingPower: true,
    powerPeekTargets: [{ ...own, faceUp: false }] });
  expect(slot(own)).toEqual({ kind: 'none', enabled: false, selected: false, peeked: true });
});

it.each([
  ['attemptMatch', { drawnCard: null }],
  ['chooseCardToGive', { pendingMatch: gift, drawnCard: null }],
])('keeps only the submitted slot selected during %s', (action, state) => {
  const { slot } = board({ ...state, pendingRequest: { action, target: own } });
  expect(slot(own)).toMatchObject({ selected: true, enabled: false });
  expect(slot(other).selected).toBe(false);
  expect(slot({ ...own, handSlotId: 2 }).selected).toBe(false);
});

it.each([
  ['blindSwap', 'awaitingTargets'],
  ['onePeekSwap', 'awaitingSwap'],
  ['twoPeekSwap', 'awaitingSwap'],
])('%s keeps the first slot selectable and requires a different hand for the second', (power, stage) => {
  const { slot, actions } = board({ resolvingPower: true, powerPrompt: { power, stage } });
  expect(slot(own)).toMatchObject({ kind: 'swap', label: 'Swap slot 1', enabled: true });
  act(() => slot(own).onAction());
  expect(slot(own)).toMatchObject({ selected: true, enabled: true });
  expect(slot({ ...own, handSlotId: 2 }).onAction).toBeUndefined();
  expect(actions.choosePowerTargets).not.toHaveBeenCalled();
  act(() => slot(other).onAction());
  expect(actions.choosePowerTargets).toHaveBeenCalledWith({ first: own, second: other });
});
