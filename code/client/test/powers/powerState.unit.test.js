// Client power transitions retain authorized views and erase private buffers at boundaries.
import { expect, it } from 'vitest';
import { gameClientReducer as reduce } from '../../src/game/gameClientReducer.js';
import { selectGameClient } from '../../src/game/gameSelectors.js';
import { gameplayRequested } from '../helpers/gameplayRequest.js';
import { powerClientState, peek, cards, players } from '../helpers/powerClient.js';

const start = { type: 'powerResolutionStarted', notice: { playerId: 'p1' } };
const available = { type: 'powerAvailable', notice: { power: 'selfPeek' } };
const reveal = { type: 'powerCardRevealed', card: { playerId: 'p1', faceUp: true, cardId: 7 } };
const result = { type: 'powerPeekResult', notice: peek };

function activate(offered) {
  return [gameplayRequested({ action: 'usePower' }), start, reveal].reduce(reduce, offered);
}

function targeting(power) {
  const offered = reduce(powerClientState(), { type: 'powerAvailable', notice: { power } });
  return reduce(activate(offered), gameplayRequested({ action: 'choosePowerTargets' }));
}

function viewing() {
  return reduce(targeting('selfPeek'), result);
}

it('offers before resolution without blocking replacement, and preserves the offer through activation', () => {
  const offered = reduce(powerClientState(), available);
  expect(offered.resolvingPower).toBe(false);
  expect(selectGameClient(offered).permissions).toMatchObject({ canUsePower: true, canSkipPower: true, canReplace: true, canDiscardDrawn: false });
  const started = reduce(reduce(offered, gameplayRequested({ action: 'usePower' })), start);
  expect(started.gameplayRequest).toEqual({ action: 'usePower' });
  expect(started.powerPrompt).toBe(offered.powerPrompt);
  expect(selectGameClient(started).permissions.canReplace).toBe(false);
  expect(reduce(started, reveal).powerPrompt.stage).toBe('awaitingTargets');
  expect(reduce(powerClientState('p2'), available).powerPrompt).toBeNull();
});

function kingViewing(localId = 'p1') {
  const state = localId === 'p1' ? targeting('twoPeekSwap') : [start, reveal].reduce(reduce, powerClientState(localId));
  return reduce(state, { type: 'powerPeekResult', notice: { targets: [
    { playerId: 'p1', handSlotId: 1, faceUp: true, cardId: 3 },
    { playerId: 'p1', handSlotId: 2, faceUp: true, cardId: 4 },
  ] } });
}

it('closing a king peek hides both faces, opens swap without locking, and restores only on a stage rejection', () => {
  const viewing = kingViewing();
  expect(viewing.powerPeekTargets).toHaveLength(2);
  const afterPeek = reduce(viewing, gameplayRequested({ action: 'finishPowerPeek' }));
  expect(afterPeek.powerPrompt.stage).toBe('awaitingSwap');
  expect(selectGameClient(afterPeek).view.powerPeekTargets).toEqual([]);
  expect(afterPeek.powerPeekTargets).toBe(viewing.powerPeekTargets);
  expect(selectGameClient(afterPeek).permissions).toMatchObject({ canChoosePowerSwap: true, canFinishPowerPeek: false, canSkipPower: true, canDraw: false });
  const choosing = reduce(afterPeek, gameplayRequested({ action: 'choosePowerSwap' }));
  const retry = reduce(choosing, { type: 'serverErrorReceived', error: { code: 'INVALID_POWER_TARGET', message: 'Retry swap' } });
  expect(retry.powerPrompt.stage).toBe('awaitingSwap');
  expect(selectGameClient(retry).view.powerPeekTargets).toEqual([]);
  const restored = reduce(choosing, { type: 'serverErrorReceived', error: { code: 'POWER_NOT_AVAILABLE', message: 'Peek completion rejected' } });
  expect(restored.powerPrompt.stage).toBe('awaitingPeekDone');
  expect(selectGameClient(restored).view.powerPeekTargets).toHaveLength(2);
  const observer = kingViewing('p2');
  expect(observer.powerPeekTargets).toEqual(viewing.powerPeekTargets.map(({ playerId, handSlotId }) => ({ playerId, handSlotId, faceUp: false })));
});

it.each(['abort', 'disconnect', 'deal', 'turn'])('erases the private buffer after closing the peek on %s', boundary => {
  const afterPeek = reduce(kingViewing(), gameplayRequested({ action: 'finishPowerPeek' }));
  const actions = {
    abort: { type: 'gameAborted', notice: { reason: 'SERVER_ERROR', lobby: { players } } },
    disconnect: { type: 'connectionLost' },
    deal: { type: 'dealReceived', cards },
    turn: { type: 'turnChanged', playerId: 'p2' },
  };
  const reset = reduce(afterPeek, actions[boundary]);
  expect(reset.powerPeekTargets).toEqual([]);
  expect(reset.powerPrompt).toBeNull();
});

it('Jack retains the held card until discard and preserves its exchange through turn advancement', () => {
  const offered = reduce(powerClientState(), { type: 'powerAvailable', notice: { power: 'blindSwap' } });
  let state = activate(offered);
  const held = state.drawnCard;
  expect(selectGameClient(state).permissions).toMatchObject({ canChoosePowerTargets: true, canFinishPowerPeek: false });
  expect(reduce(state, result)).toBe(state);
  const notice = { kind: 'power', first: { playerId: 'p1', handSlotId: 1 }, second: { playerId: 'p2', handSlotId: 1 } };
  state = reduce(state, gameplayRequested({ action: 'choosePowerTargets' }));
  state = reduce(state, { type: 'cardSwapReceived', notice });
  expect(state.drawnCard).toBe(held);
  expect(state.resolvingPower).toBe(true);
  expect(state.cards.every(card => !card.faceUp && !('cardId' in card))).toBe(true);
  expect(state.powerPeekTargets).toEqual([]);
  expect(state.powerPrompt).toBeNull();
  const movement = state.movement;
  expect(reduce(state, { type: 'cardSwapReceived', notice })).toBe(state);
  state = reduce(state, { type: 'discardPileReceived', top: { cardId: 11 } });
  expect(state).toMatchObject({ drawnCard: null, resolvingPower: false, awaitingTurn: true });
  expect(state.movement).toBe(movement);
  state = reduce(state, { type: 'turnChanged', playerId: 'p2' });
  expect(state.movement).toBe(movement);
  expect(state.gameplayRequest).toBeNull();
});

function poweredDiscard() {
  const before = powerClientState();
  const pending = reduce(before, gameplayRequested({ action: 'discardDrawnCard' }));
  const started = reduce(pending, start);
  return { before, pending, started, prompted: reduce(started, available) };
}

it('starts privately, retains the shared card and old discard, and blocks ordinary actions', () => {
  const { before, pending, started, prompted } = poweredDiscard();
  expect(selectGameClient(before).permissions.canDiscardDrawn).toBe(true);
  expect(pending).toMatchObject({ gameplayRequest: { action: 'discardDrawnCard' }, turnPending: true });
  expect(started).toMatchObject({ resolvingPower: true, powerPrompt: null });
  expect(started.drawnCard).toBe(before.drawnCard);
  expect(started.discardTop).toBe(before.discardTop);
  expect(prompted.powerPrompt).toEqual({ power: 'selfPeek', stage: 'awaitingChoice' });
  expect(selectGameClient(prompted).permissions).toMatchObject({
    canDraw: false, canDrawDiscard: false, canReplace: false, canDiscardDrawn: false,
    canFinishPowerPeek: false,
  });
});

// Workstream C (#13) must remove this expected failure when direct powered discards go away.
it.fails('releases a powered discard request so the drawer can use or skip the power', () => {
  const { started, prompted } = poweredDiscard();
  expect.soft(started).toMatchObject({ gameplayRequest: null, turnPending: false });
  expect(selectGameClient(prompted).permissions).toMatchObject({ canUsePower: true, canSkipPower: true });
});

it('public reveal preserves source and movement; peeks never change baseline hands', () => {
  const before = powerClientState('p2');
  before.movement = { id: 1, kind: 'draw', source: 'deck' };
  const revealed = [start, reveal].reduce(reduce, before);
  expect(revealed.drawnCard).toEqual({ playerId: 'p1', source: 'deck', faceUp: true, cardId: 7 });
  expect(revealed.movement).toBe(before.movement);
  expect(revealed.movementId).toBe(before.movementId);
  const other = reduce(revealed, result);
  expect(other.powerPrompt).toBeNull();
  expect(other.powerPeekTargets).toEqual([{ playerId: 'p1', handSlotId: 2, faceUp: false }]);
  expect(other.cards).toBe(before.cards);
  const own = viewing();
  expect(own.powerPeekTargets).toEqual(peek.targets);
  expect(own.powerPeekTargets[0]).not.toBe(peek.targets[0]);
  expect(own.cards.every(card => !card.faceUp && !('cardId' in card))).toBe(true);
  expect(selectGameClient(own).permissions).toMatchObject({ canFinishPowerPeek: true, canUsePower: false, canSkipPower: false });
});

it('closing a peek hides authorized peek faces immediately and rejection restores them without enabling ordinary actions', () => {
  const state = viewing();
  const pending = reduce(state, gameplayRequested({ action: 'finishPowerPeek' }));
  expect(pending.powerPeekTargets).toEqual(peek.targets);
  expect(selectGameClient(pending).view.powerPeekTargets).toEqual([]);
  const rejected = reduce(pending, { type: 'serverErrorReceived', error: { code: 'POWER_NOT_AVAILABLE', message: 'Try closing the peek again' } });
  expect(selectGameClient(rejected).view.powerPeekTargets).toEqual(peek.targets);
  expect(selectGameClient(rejected).permissions).toMatchObject({ canFinishPowerPeek: true, canReplace: false, canDiscardDrawn: false });
});

it.each([
  { type: 'discardPileReceived', top: { cardId: 7 } },
  { type: 'turnChanged', playerId: 'p2' },
  { type: 'dealReceived', cards },
  { type: 'gameAborted', notice: { reason: 'SERVER_ERROR', lobby: { players } } },
  { type: 'connectionLost' },
])('clears power state and ignores late notifications after $type', action => {
  const state = reduce(viewing(), action);
  expect(state).toMatchObject({ resolvingPower: false, powerPrompt: null, powerPeekTargets: [], pendingPowerAction: null });
  for (const late of [start, available, reveal, result]) expect(reduce(state, late)).toBe(state);
  if (action.type === 'discardPileReceived') {
    expect(state.drawnCard).toBeNull();
    expect(state.awaitingTurn).toBe(true);
    expect(selectGameClient(state).permissions.canDraw).toBe(false);
  }
});

it('ignores mismatched notifications and strips face IDs from facedown peek results', () => {
  const before = powerClientState();
  for (const action of [reveal, result, { ...start, notice: { playerId: 'p2' } }]) expect(reduce(before, action)).toBe(before);
  const prompted = targeting('selfPeek');
  const hidden = reduce(prompted, { type: 'powerPeekResult', notice: { targets: [{ ...peek.targets[0], faceUp: false }] } });
  expect(hidden.powerPeekTargets).toEqual([{ playerId: 'p1', handSlotId: 2, faceUp: false }]);
});

it('duplicate power/draw events cannot unlock a pending peek completion or reopen a choice', () => {
  const pending = reduce(viewing(), gameplayRequested({ action: 'finishPowerPeek' }));
  for (const late of [start, available, reveal, result, {
    type: 'drawnCardReceived', card: { playerId: 'p1', source: 'deck', faceUp: false },
  }]) expect(reduce(pending, late)).toBe(pending);
  expect(selectGameClient(pending).view.powerPeekTargets).toEqual([]);
  expect(selectGameClient(pending).permissions.canFinishPowerPeek).toBe(false);
});

for (const targetId of ['p2', 'p3', 'p4']) {
  it('opponent peek accepts ' + targetId + ' and preserves its prompt identity through peek completion', () => {
    let state = reduce(powerClientState(), { ...available, notice: { power: 'opponentPeek' } });
    expect(selectGameClient(state).permissions.canUsePower).toBe(true);
    state = reduce(activate(state), gameplayRequested({ action: 'choosePowerTargets' }));
    const ownResult = { ...result, notice: { targets: [{ ...peek.targets[0], playerId: 'p1' }] } };
    expect(reduce(state, ownResult)).toBe(state);
    state = reduce(state, { ...result, notice: { targets: [{ ...peek.targets[0], playerId: targetId }] } });
    expect(state.powerPrompt).toEqual({ power: 'opponentPeek', stage: 'awaitingPeekDone' });
    expect(state.powerPeekTargets[0]).toMatchObject({ playerId: targetId, faceUp: true, cardId: 12 });
    expect(state.cards.every(card => !card.faceUp && !('cardId' in card))).toBe(true);
    const pending = reduce(state, gameplayRequested({ action: 'finishPowerPeek' }));
    expect(selectGameClient(pending).view.powerPeekTargets).toEqual([]);
    const retry = reduce(pending, { type: 'serverErrorReceived', error: { code: 'POWER_NOT_AVAILABLE', message: 'Retry' } });
    expect(selectGameClient(retry).view.powerPeekTargets).toEqual(state.powerPeekTargets);
    for (const action of [
      { type: 'discardPileReceived', top: { cardId: 9 } },
      { type: 'turnChanged', playerId: 'p2' },
      { type: 'dealReceived', cards },
      { type: 'gameAborted', notice: { reason: 'SERVER_ERROR', lobby: { players } } },
      { type: 'connectionLost' },
    ]) {
      const cleared = reduce(state, action);
      expect(cleared.powerPeekTargets).toEqual([]);
      expect(cleared.powerPrompt).toBeNull();
      expect(reduce(cleared, result)).toBe(cleared);
    }
  });
}
it('targeted opponent strips even unexpected face IDs and receives no prompt', () => {
  const state = [start, reveal].reduce(reduce, powerClientState('p2'));
  const viewed = reduce(state, { ...result, notice: { targets: [{ ...peek.targets[0], playerId: 'p2' }] } });
  expect(viewed.powerPeekTargets).toEqual([{ playerId: 'p2', handSlotId: 2, faceUp: false }]);
  expect(viewed.powerPrompt).toBeNull();
});

it('activation confirms target selection once, preserving piles, hands, and movement', () => {
  const before = reduce(powerClientState(), available);
  expect(reduce(before, result)).toBe(before);
  const pending = reduce(before, gameplayRequested({ action: 'usePower' }));
  const activated = [start, reveal].reduce(reduce, pending);
  expect(activated.gameplayRequest).toBeNull();
  expect(activated.powerPrompt.stage).toBe('awaitingTargets');
  expect(activated.turnPending).toBe(false);
  expect(activated.cards).toBe(before.cards);
  expect(activated.discardTop).toBe(before.discardTop);
  expect(activated.movement).toBe(before.movement);
  for (const action of ['choosePowerTargets', 'skipPower']) {
    const locked = reduce(activated, gameplayRequested({ action }));
    expect(locked.gameplayRequest).toEqual({ action });
    expect(reduce(locked, reveal)).toBe(locked);
  }
});
