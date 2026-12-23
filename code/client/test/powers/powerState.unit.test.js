// Client power transitions retain authorized views and erase private buffers at boundaries.
import { expect, it } from 'vitest';
import { gameClientReducer as reduce } from '../../src/game/gameClientReducer.js';
import { selectGameClient } from '../../src/game/gameSelectors.js';
import { gameplayRequested } from '../helpers/gameplayRequest.js';
import { activation, powerClientState, peek, cards, players } from '../helpers/powerClient.js';

const acknowledge = state => reduce(state, { type: 'commandAcknowledged' });
const reveal = { type: 'powerActivated', notice: activation() };
const result = { type: 'powerPeekResult', notice: peek };

function activate(offered) {
  const pending = reduce(offered, gameplayRequested({ action: 'usePower' }));
  return acknowledge(reduce(pending, { type: 'powerActivated', notice: activation(offered.powerPrompt.power) }));
}

function drawPower(power) {
  const { drawnCard, ...state } = powerClientState();
  const pending = reduce({ ...state, drawnCard: null }, gameplayRequested({ action: 'drawCard', source: 'deck' }));
  return acknowledge(reduce(pending, { type: 'drawnCardReceived', card: { ...drawnCard, cardId: activation(power).cardId, availablePower: power } }));
}

function targeting(power) {
  const offered = drawPower(power);
  return reduce(activate(offered), gameplayRequested({ action: 'choosePowerTargets' }));
}

function viewing() {
  return acknowledge(reduce(targeting('selfPeek'), result));
}

it('offers before resolution without blocking replacement, and preserves the offer through activation', () => {
  const offered = drawPower('selfPeek');
  expect(offered.gameplayRequest).toBeNull();
  expect(offered.powerPrompt).toEqual({ power: 'selfPeek', stage: 'awaitingChoice' });
  expect(offered.resolvingPower).toBe(false);
  expect(selectGameClient(offered).permissions).toMatchObject({ canUsePower: true, canSkipPower: true, canReplace: true, canDiscardDrawn: false });
  const pending = reduce(offered, gameplayRequested({ action: 'usePower' }));
  expect(pending.gameplayRequest).toEqual({ action: 'usePower' });
  expect(pending.powerPrompt).toBe(offered.powerPrompt);
  expect(selectGameClient(pending).permissions.canReplace).toBe(false);
  expect(reduce(pending, { ...reveal, notice: activation('blindSwap') })).toBe(pending);
  expect(reduce(pending, reveal).powerPrompt.stage).toBe('awaitingTargets');
});

function kingViewing(localId = 'p1') {
  const state = localId === 'p1' ? targeting('twoPeekSwap')
    : reduce(powerClientState(localId), { type: 'powerActivated', notice: activation('twoPeekSwap') });
  const viewed = reduce(state, { type: 'powerPeekResult', notice: { targets: [
    { playerId: 'p1', handSlotId: 1, faceUp: true, cardId: 3 },
    { playerId: 'p1', handSlotId: 2, faceUp: true, cardId: 4 },
  ] } });
  return localId === 'p1' ? acknowledge(viewed) : viewed;
}

it('closing a king peek hides both faces, waits for acknowledgement, and restores only on a peek rejection', () => {
  const viewing = kingViewing();
  expect(viewing.powerPeekTargets).toHaveLength(2);
  const afterPeek = reduce(viewing, gameplayRequested({ action: 'finishPowerPeek' }));
  expect(afterPeek.powerPrompt.stage).toBe('viewingPeek');
  expect(selectGameClient(afterPeek).view.powerPeekTargets).toEqual([]);
  expect(afterPeek.powerPeekTargets).toBe(viewing.powerPeekTargets);
  expect(selectGameClient(afterPeek).permissions).toMatchObject({ canChoosePowerSwap: false, canSkipPower: false });
  const confirmed = reduce(afterPeek, { type: 'commandAcknowledged', next: 'awaitingSwap' });
  expect(confirmed.powerPeekTargets).toEqual([]);
  expect(selectGameClient(confirmed).permissions.canChoosePowerSwap).toBe(true);
  const choosing = reduce(confirmed, gameplayRequested({ action: 'choosePowerSwap' }));
  const retry = reduce(choosing, { type: 'commandRejected', error: { code: 'INVALID_POWER_TARGET', message: 'Retry swap' } });
  expect(retry.powerPrompt.stage).toBe('awaitingSwap');
  expect(selectGameClient(retry).view.powerPeekTargets).toEqual([]);
  const restored = reduce(afterPeek, { type: 'commandRejected', error: { code: 'POWER_NOT_AVAILABLE', message: 'Peek completion rejected' } });
  expect(restored.powerPrompt.stage).toBe('viewingPeek');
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
  const offered = drawPower('blindSwap');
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
  state = acknowledge(state);
  expect(state.gameplayRequest).toBeNull();
});

it.each(['selfPeek', 'opponentPeek', 'blindSwap', 'onePeekSwap', 'twoPeekSwap'])(
  '%s never permits direct discard and activates in one public transition', power => {
    const offered = drawPower(power);
    expect(selectGameClient(offered).permissions).toMatchObject({
      canDiscardDrawn: false, canUsePower: true, canSkipPower: true, canReplace: true,
    });
    // Simulate a forced protocol request that the normal controls prevent.
    const forced = reduce(offered, gameplayRequested({ action: 'discardDrawnCard' }));
    const rejected = reduce(forced, { type: 'commandRejected', error: { code: 'POWER_CHOICE_REQUIRED', message: 'Choose' } });
    expect(rejected.gameplayRequest).toBeNull();
    expect(rejected.drawnCard).toBe(offered.drawnCard);
    expect(rejected.powerPrompt).toBe(offered.powerPrompt);
    expect(selectGameClient(rejected).permissions).toMatchObject({ canUsePower: true, canSkipPower: true, canReplace: true });
    const pending = reduce(rejected, gameplayRequested({ action: 'usePower' }));
    const notice = activation(power);
    const active = acknowledge(reduce(pending, { type: 'powerActivated', notice }));
    expect(active).toMatchObject({
      gameplayRequest: null, turnPending: false, resolvingPower: true,
      powerPrompt: { power, stage: 'awaitingTargets' },
    });
    expect(active.discardTop).toBe(offered.discardTop);
    expect(selectGameClient(active).permissions).toMatchObject({
      canDraw: false, canDrawDiscard: false, canReplace: false, canDiscardDrawn: false,
      canChoosePowerTargets: true, canSkipPower: true,
    });
  },
);

it('public reveal preserves source and movement; peeks never change baseline hands', () => {
  const before = powerClientState('p2');
  before.movement = { id: 1, kind: 'draw', source: 'deck' };
  const revealed = reduce(before, reveal);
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
  const rejected = reduce(pending, { type: 'commandRejected', error: { code: 'POWER_NOT_AVAILABLE', message: 'Try closing the peek again' } });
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
  for (const late of [reveal, result]) expect(reduce(state, late)).toBe(state);
  if (action.type === 'discardPileReceived') {
    expect(state.drawnCard).toBeNull();
    expect(state.awaitingTurn).toBe(true);
    expect(selectGameClient(state).permissions.canDraw).toBe(false);
  }
});

it('ignores mismatched notifications and strips face IDs from facedown peek results', () => {
  const before = powerClientState();
  for (const action of [reveal, result, { ...reveal, notice: { ...activation(), playerId: 'p2' } }]) expect(reduce(before, action)).toBe(before);
  const prompted = targeting('selfPeek');
  const hidden = reduce(prompted, { type: 'powerPeekResult', notice: { targets: [{ ...peek.targets[0], faceUp: false }] } });
  expect(hidden.powerPeekTargets).toEqual([{ playerId: 'p1', handSlotId: 2, faceUp: false }]);
});

it('duplicate power/draw events cannot unlock a pending peek completion or reopen a choice', () => {
  const pending = reduce(viewing(), gameplayRequested({ action: 'finishPowerPeek' }));
  for (const late of [reveal, result, {
    type: 'drawnCardReceived', card: { playerId: 'p1', source: 'deck', faceUp: false, availablePower: null },
  }]) expect(reduce(pending, late)).toBe(pending);
  expect(selectGameClient(pending).view.powerPeekTargets).toEqual([]);
  expect(selectGameClient(pending).permissions.canFinishPowerPeek).toBe(false);
});

for (const targetId of ['p2', 'p3', 'p4']) {
  it('opponent peek accepts ' + targetId + ' and preserves its prompt identity through peek completion', () => {
    let state = drawPower('opponentPeek');
    expect(selectGameClient(state).permissions.canUsePower).toBe(true);
    state = reduce(activate(state), gameplayRequested({ action: 'choosePowerTargets' }));
    const ownResult = { ...result, notice: { targets: [{ ...peek.targets[0], playerId: 'p1' }] } };
    expect(reduce(state, ownResult)).toBe(state);
    state = reduce(state, { ...result, notice: { targets: [{ ...peek.targets[0], playerId: targetId }] } });
    state = acknowledge(state);
    expect(state.powerPrompt).toEqual({ power: 'opponentPeek', stage: 'viewingPeek' });
    expect(state.powerPeekTargets[0]).toMatchObject({ playerId: targetId, faceUp: true, cardId: 12 });
    expect(state.cards.every(card => !card.faceUp && !('cardId' in card))).toBe(true);
    const pending = reduce(state, gameplayRequested({ action: 'finishPowerPeek' }));
    expect(selectGameClient(pending).view.powerPeekTargets).toEqual([]);
    const retry = reduce(pending, { type: 'commandRejected', error: { code: 'POWER_NOT_AVAILABLE', message: 'Retry' } });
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
  const state = reduce(powerClientState('p2'), { type: 'powerActivated', notice: activation('opponentPeek') });
  const viewed = reduce(state, { ...result, notice: { targets: [{ ...peek.targets[0], playerId: 'p2' }] } });
  expect(viewed.powerPeekTargets).toEqual([{ playerId: 'p2', handSlotId: 2, faceUp: false }]);
  expect(viewed.powerPrompt).toBeNull();
});

it('activation confirms target selection once, preserving piles, hands, and movement', () => {
  const before = drawPower('selfPeek');
  expect(reduce(before, result)).toBe(before);
  const pending = reduce(before, gameplayRequested({ action: 'usePower' }));
  const revealed = reduce(pending, reveal);
  expect(revealed.gameplayRequest.action).toBe('usePower');
  const activated = acknowledge(revealed);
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
