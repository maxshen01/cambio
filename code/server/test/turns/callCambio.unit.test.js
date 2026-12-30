// A declaration records the caller without resolving any part of the current turn.
import assert from 'node:assert/strict';
import test from 'node:test';
import { callCambio, drawCard } from '../../src/game/turns/actions.js';
import { usePower, choosePowerTargets, finishPowerPeek } from '../../src/game/turns/powers.js';
import { activeGame, drawnPower, rejectsUnchanged } from '../helpers/activeGame.js';

function assertOnlyDeclarationChanges(state) {
  const expected = structuredClone(state);
  expected.cambioCalledBy = state.turn;
  expected.players.find(player => player.id === state.turn).calledCambio = true;
  callCambio(state, state.turn);
  assert.deepEqual(state, expected);
}

test('the current seat can call before drawing, but nobody can declare again', () => {
  const state = activeGame();
  state.turn = 'p3';
  assertOnlyDeclarationChanges(state);
  rejectsUnchanged(state, () => callCambio(state, 'p3'), 'CAMBIO_ALREADY_CALLED');
  state.phase = 'finalRound';
  state.turn = 'p4';
  rejectsUnchanged(state, () => callCambio(state, 'p4'), 'CAMBIO_ALREADY_CALLED');
});

for (const source of ['deck', 'discard']) {
  test(`calling preserves a held ${source} card and existing attempts`, () => {
    const state = activeGame();
    state.discardPile.cards.push(state.deck.cards.pop(), state.deck.cards.pop());
    state.discardPile.topMatchStatus = 'eligible';
    state.matchAttemptedBy.add('p2');
    drawCard(state, 'p1', { source });
    assertOnlyDeclarationChanges(state);
  });
}

for (const stage of ['offer', 'awaitingTargets', 'viewingPeek', 'awaitingSwap']) {
  test(`calling preserves the black queen power at ${stage}`, () => {
    const state = drawnPower(12, 'p1', 'clubs');
    if (stage !== 'offer') usePower(state, 'p1');
    if (stage === 'viewingPeek' || stage === 'awaitingSwap') {
      choosePowerTargets(state, 'p1', { peekTargets: [{ playerId: 'p2', handSlotId: 1 }] });
    }
    if (stage === 'awaitingSwap') finishPowerPeek(state, 'p1');
    assertOnlyDeclarationChanges(state);
  });
}

test('only a seated turn holder may call', () => {
  const state = activeGame();
  rejectsUnchanged(state, () => callCambio(state, 'observer'), 'NOT_IN_ROOM');
  rejectsUnchanged(state, () => callCambio(state, 'p2'), 'NOT_YOUR_TURN');
});

test('a declaration requires an unresolved active turn', () => {
  for (const phase of ['waitingForPlayers', 'memorization', 'finalRound', 'roundOver', 'gameAborted']) {
    const state = activeGame();
    state.phase = phase;
    rejectsUnchanged(state, () => callCambio(state, 'p1'), 'CAMBIO_NOT_AVAILABLE');
  }
  const state = activeGame();
  state.turnStep = null;
  rejectsUnchanged(state, () => callCambio(state, 'p1'), 'CAMBIO_NOT_AVAILABLE');
});
