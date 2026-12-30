// Client power transitions retain authorized views and erase private buffers at boundaries.
import { expect, it } from 'vitest';
import { gameClientReducer as reduce } from '../../src/game/gameClientReducer.js';
import { selectGameClient } from '../../src/game/gameSelectors.js';
import { gameplayRequested } from '../helpers/gameplayRequest.js';
import { activation, activeClientState, powerDraw, peek, cards, players } from '../helpers/powerClient.js';

const acknowledge = state => reduce(state, { type: 'commandAcknowledged' });
const reveal = { type: 'powerActivated', notice: activation() };
const result = { type: 'powerPeekResult', notice: peek };

function activate(offered) {
  const pending = reduce(offered, gameplayRequested({ action: 'usePower' }));
  return acknowledge(reduce(pending, { type: 'powerActivated', notice: activation(offered.powerPrompt.power) }));
}

function drawPower(power, localId = 'p1') {
  const state = activeClientState(localId);
  const draw = { type: 'drawnCardReceived', card: powerDraw(power, localId) };
  if (localId !== 'p1') return reduce(state, draw);
  const pending = reduce(state, gameplayRequested({ action: 'drawCard', source: 'deck' }));
  return acknowledge(reduce(pending, draw));
}

function targeting(power) {
  const offered = drawPower(power);
  return reduce(activate(offered), gameplayRequested({ action: 'choosePowerTargets' }));
}

function viewing() {
  return acknowledge(reduce(targeting('selfPeek'), result));
}

function kingViewing(localId = 'p1') {
  const state = localId === 'p1' ? targeting('twoPeekSwap')
    : reduce(drawPower('twoPeekSwap', localId), { type: 'powerActivated', notice: activation('twoPeekSwap') });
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
    deal: { type: 'dealReceived', dealId: 1, cards },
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
  expect(state.pendingRequest).toBeNull();
});

const powers = ['selfPeek', 'opponentPeek', 'blindSwap', 'onePeekSwap', 'twoPeekSwap'];

it.each(powers)('%s rejects a forced direct discard without losing the offer', power => {
  const offered = drawPower(power);
  expect(offered).toMatchObject({
    pendingRequest: null, resolvingPower: false, powerPrompt: { power, stage: 'awaitingChoice' },
  });
  expect(reduce(offered, result)).toBe(offered);
  expect(selectGameClient(offered).permissions).toMatchObject({
    canDiscardDrawn: false, canUsePower: true, canSkipPower: true, canReplace: true,
  });
  // Simulate a forced protocol request that the normal controls prevent.
  const forced = reduce(offered, gameplayRequested({ action: 'discardDrawnCard' }));
  expect(forced.pendingRequest).toEqual({ action: 'discardDrawnCard' });
  const rejected = reduce(forced, { type: 'commandRejected', error: { code: 'POWER_CHOICE_REQUIRED', message: 'Choose' } });
  expect(rejected.pendingRequest).toBeNull();
  expect(rejected.drawnCard).toBe(offered.drawnCard);
  expect(rejected.powerPrompt).toBe(offered.powerPrompt);
  expect(selectGameClient(rejected).permissions).toMatchObject({ canUsePower: true, canSkipPower: true, canReplace: true });
  const retried = activate(rejected);
  expect(retried.pendingRequest).toBeNull();
  expect(selectGameClient(retried).permissions.canChoosePowerTargets).toBe(true);
});

it.each(powers)('%s activates in one public transition and stays locked until acknowledged', power => {
  const offered = drawPower(power);
  const pending = reduce(offered, gameplayRequested({ action: 'usePower' }));
  const notice = activation(power);
  expect(pending.pendingRequest).toEqual({ action: 'usePower' });
  expect(pending.powerPrompt).toBe(offered.powerPrompt);
  expect(selectGameClient(pending).permissions.canReplace).toBe(false);
  const mismatch = activation(power === 'blindSwap' ? 'selfPeek' : 'blindSwap');
  expect(reduce(pending, { ...reveal, notice: mismatch })).toBe(pending);
  const revealed = reduce(pending, { type: 'powerActivated', notice });
  expect(revealed.pendingRequest.action).toBe('usePower');
  expect(revealed.powerPrompt.stage).toBe('awaitingTargets');
  const active = acknowledge(revealed);
  expect(active.cards).toBe(offered.cards);
  expect(active.movement).toBe(offered.movement);
  expect(active).toMatchObject({
    pendingRequest: null, resolvingPower: true,
    powerPrompt: { power, stage: 'awaitingTargets' },
  });
  expect(active.discardTop).toBe(offered.discardTop);
  expect(selectGameClient(active).permissions).toMatchObject({
    canDraw: false, canDrawDiscard: false, canReplace: false, canDiscardDrawn: false,
    canChoosePowerTargets: true, canSkipPower: true,
  });
});

it('public reveal preserves source and movement; peeks never change baseline hands', () => {
  const before = drawPower('selfPeek', 'p2');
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

it('ignores mismatched notifications and strips face IDs from facedown peek results', () => {
  // An ordinary draw has no offer, even if a spurious activation names the same face.
  const before = reduce(activeClientState(), { type: 'drawnCardReceived',
    card: { ...powerDraw(), cardId: 6, availablePower: null } });
  expect(reduce(before, { ...reveal, notice: { ...activation(), cardId: 6 } })).toBe(before);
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

const simplePeeks = ['p1', 'p2', 'p3', 'p4'].map(targetId => {
  const power = targetId === 'p1' ? 'selfPeek' : 'opponentPeek';
  const targets = [{ ...peek.targets[0], playerId: targetId }];
  const viewed = { type: 'powerPeekResult', notice: { targets } };
  return { power, targetId, viewed };
});

it.each(simplePeeks)('peek at $targetId retains only authorized faces through rejection', ({ power, viewed }) => {
  const pending = targeting(power);
  if (power === 'opponentPeek') expect(reduce(pending, result)).toBe(pending);
  const { targets } = viewed.notice;
  const state = acknowledge(reduce(pending, viewed));
  expect(state.powerPrompt).toEqual({ power, stage: 'viewingPeek' });
  expect(state.powerPeekTargets).toEqual(targets);
  expect(state.cards.every(card => !card.faceUp && !('cardId' in card))).toBe(true);

  const closing = reduce(state, gameplayRequested({ action: 'finishPowerPeek' }));
  expect(closing.powerPeekTargets).toEqual(targets);
  expect(selectGameClient(closing).view.powerPeekTargets).toEqual([]);
  const retry = reduce(closing, { type: 'commandRejected', error: { code: 'POWER_NOT_AVAILABLE', message: 'Retry' } });
  expect(selectGameClient(retry).view.powerPeekTargets).toEqual(targets);
  expect(selectGameClient(retry).permissions).toMatchObject({ canFinishPowerPeek: true, canReplace: false, canDiscardDrawn: false });
});

it.each([
  { type: 'discardPileReceived' },
  { type: 'turnChanged', playerId: 'p2' },
  { type: 'dealReceived', dealId: 1, cards },
  { type: 'gameAborted', notice: { reason: 'SERVER_ERROR', lobby: { players } } },
  { type: 'connectionLost' },
])('clears simple peeks and ignores stale events after $type', boundary => {
  for (const { power, viewed } of simplePeeks) {
    const state = acknowledge(reduce(targeting(power), viewed));
    const action = boundary.type === 'discardPileReceived' ? { ...boundary, top: { cardId: activation(power).cardId } } : boundary;
    const cleared = reduce(state, action);
    expect(cleared, action.type).toMatchObject({ resolvingPower: false, powerPeekTargets: [], powerPrompt: null, pendingRequest: null });
    for (const late of [{ ...reveal, notice: activation(power) }, viewed]) {
      expect(reduce(cleared, late), action.type).toBe(cleared);
    }
    if (action.type === 'discardPileReceived') {
      expect(cleared.drawnCard).toBeNull();
      expect(cleared.awaitingTurn).toBe(true);
      expect(selectGameClient(cleared).permissions.canDraw).toBe(false);
    }
  }
});

it('targeted opponent strips even unexpected face IDs and receives no prompt', () => {
  const state = reduce(drawPower('opponentPeek', 'p2'), { type: 'powerActivated', notice: activation('opponentPeek') });
  const viewed = reduce(state, { ...result, notice: { targets: [{ ...peek.targets[0], playerId: 'p2' }] } });
  expect(viewed.powerPeekTargets).toEqual([{ playerId: 'p2', handSlotId: 2, faceUp: false }]);
  expect(viewed.powerPrompt).toBeNull();
});

it('duplicate activation cannot release a target or Skip request', () => {
  const activated = activate(drawPower('selfPeek'));
  for (const action of ['choosePowerTargets', 'skipPower']) {
    const locked = reduce(activated, gameplayRequested({ action }));
    expect(locked.pendingRequest).toEqual({ action });
    expect(reduce(locked, reveal)).toBe(locked);
  }
});
