// Validates outgoing player requests and acquires immediate locks before React rerenders.
import { useCallback } from 'react';
import { checkDisplayName } from '../../../shared/displayName.js';
import { logClientEvent } from '../socket/log.js';
import { createCommandDispatcher } from './gameRequests.js';
import { selectGameClient } from './gameSelectors.js';
import { isValidPowerSelection } from './powerPolicy.js';

/** Check actions against the latest synchronous state, including earlier commands in this render.
 * @param {{ socket: import('./sessionControl.js').GameSocket,
 * dispatch: import('./sessionControl.js').ClientDispatch,
 * session: import('./sessionControl.js').SessionRef }} options
 */
export function useGameActions({ socket, dispatch, session }) {
  const control = session.current;
  const submit = createCommandDispatcher(control, socket, dispatch);
  const current = () => selectGameClient(control.state);
  const notifyNameChanged = useCallback(() => dispatch({ type: 'nameEdited' }), [dispatch]);

  /** Retry initial failures on the same socket, without automatic reconnection. */
  function retryConnection() {
    if (!current().permissions.canRetry || control.connecting || control.lost) return;
    control.connecting = true;
    dispatch({ type: 'connectionRetryStarted' });
    logClientEvent('connect', 'retry');
    socket.connect();
  }

  /** @param {string} displayName */
  function joinLobby(displayName) {
    const checked = checkDisplayName(displayName);
    if (checked.name === null) return;
    const display = checked.name;
    submit('canJoin', { action: 'joinRoom' }, ack => socket.emit('joinRoom', { displayName: display }, ack));
  }

  function toggleReady() {
    if (current().view.localPlayer?.isReady) {
      submit('canReady', { action: 'unready' }, ack => socket.emit('unready', {}, ack));
      return;
    }
    const { stage, dealId } = control.state;
    /** @type {import('../../../shared/protocol.js').ReadyRequest} */
    const payload = stage === 'memorization' ? { dealId } : {};
    submit('canReady', { action: 'ready' }, ack => socket.emit('ready', payload, ack));
  }

  function callCambio() {
    submit('canCallCambio', { action: 'callCambio' }, ack => socket.emit('callCambio', {}, ack));
  }

  function drawFromDeck() {
    submit('canDraw', { action: 'drawCard', source: 'deck' },
      ack => socket.emit('drawCard', { source: 'deck' }, ack));
  }
  function drawFromDiscard() {
    submit('canDrawDiscard', { action: 'drawCard', source: 'discard' },
      ack => socket.emit('drawCard', { source: 'discard' }, ack));
  }
  function discardDrawnCard() {
    submit('canDiscardDrawn', { action: 'discardDrawnCard' },
      ack => socket.emit('discardDrawnCard', {}, ack));
  }
  /** @param {import('../../../shared/protocol.js').HandSlotId} handSlotId */
  function replaceHandCard(handSlotId) {
    const state = control.state;
    if (!state.identity || !state.cards.some(card => card.playerId === state.identity?.playerId && card.handSlotId === handSlotId)) return;
    const target = { playerId: state.identity.playerId, handSlotId };
    submit('canReplace', { action: 'swapDrawnCard', target }, ack => socket.emit('swapDrawnCard', { target }, ack));
  }

  /** The reveal updates the board while the activation acknowledgement unlocks targeting. */
  function usePower() {
    submit('canUsePower', { action: 'usePower' },
      ack => socket.emit('usePower', {}, ack));
  }

  /** Check current occupancy and power-specific ownership before locking the request.
   * @param {import('../../../shared/protocol.js').HandSlotRef | import('../../../shared/protocol.js').HandSlotRef[] | import('../../../shared/protocol.js').PlayerSwap} target
   */
  function choosePowerTargets(target) {
    const state = control.state;
    if (!state.identity || !target || !state.powerPrompt) return;
    if (state.powerPrompt.stage === 'awaitingSwap') {
      if ('first' in target) choosePowerSwap(target);
      return;
    }
    /** @type {import('../../../shared/protocol.js').ChoosePowerTargetsRequest} */
    let payload;
    const policy = current().view.powerSelectionPolicy;
    if (!policy) return;
    if (policy.kind === 'swap') {
      if (!('first' in target) || !isValidPowerSelection(policy, [target.first, target.second], state.cards, state.identity.playerId)) return;
      payload = {
        first: { playerId: target.first.playerId, handSlotId: target.first.handSlotId },
        second: { playerId: target.second.playerId, handSlotId: target.second.handSlotId },
      };
    } else if (policy.payload === 'peekTargets') {
      if (!Array.isArray(target) || !isValidPowerSelection(policy, target, state.cards, state.identity.playerId)) return;
      payload = { peekTargets: target.map(ref => ({ playerId: ref.playerId, handSlotId: ref.handSlotId })) };
    } else {
      if (!('playerId' in target) || !isValidPowerSelection(policy, [target], state.cards, state.identity.playerId)) return;
      payload = { peekTarget: { playerId: target.playerId, handSlotId: target.handSlotId } };
    }
    submit('canChoosePowerTargets', { action: 'choosePowerTargets' },
      ack => socket.emit('choosePowerTargets', payload, ack));
  }
  /** Submit the optional post-peek exchange using the same immediate request lock.
   * @param {import('../../../shared/protocol.js').PlayerSwap} pair
   */
  function choosePowerSwap(pair) {
    const state = control.state;
    const targets = pair && [pair.first, pair.second];
    const policy = current().view.powerSelectionPolicy;
    if (!targets || !state.identity || !isValidPowerSelection(policy, targets, state.cards, state.identity.playerId)) return;
    submit('canChoosePowerSwap', { action: 'choosePowerSwap' }, ack => socket.emit('choosePowerSwap', {
      first: { playerId: pair.first.playerId, handSlotId: pair.first.handSlotId },
      second: { playerId: pair.second.playerId, handSlotId: pair.second.handSlotId },
    }, ack));
  }
  function skipPower() {
    submit('canSkipPower', { action: 'skipPower' },
      ack => socket.emit('skipPower', {}, ack));
  }
  function finishPowerPeek() {
    submit('canFinishPowerPeek', { action: 'finishPowerPeek' },
      ack => socket.emit('finishPowerPeek', {}, ack));
  }

  /** Match any occupied slot, or choose an owned card for the mandatory gift.
   * @param {import('../../../shared/protocol.js').HandSlotRef} target
   * @param {'attemptMatch' | 'chooseCardToGive'} action
   */
  function sendHandAction(target, action) {
    const state = control.state;
    if (!target || !state.cards.some(card => card.playerId === target.playerId && card.handSlotId === target.handSlotId)
      || action === 'chooseCardToGive' && target.playerId !== state.identity?.playerId) return;
    const ref = { playerId: target.playerId, handSlotId: target.handSlotId };
    submit(action === 'attemptMatch' ? 'canMatch' : 'canGive', { action, target: ref },
      ack => socket.emit(action, { target: ref }, ack));
  }
  /** @param {import('../../../shared/protocol.js').HandSlotRef} target */
  function attemptMatch(target) { sendHandAction(target, 'attemptMatch'); }
  /** @param {import('../../../shared/protocol.js').HandSlotRef} target */
  function chooseCardToGive(target) { sendHandAction(target, 'chooseCardToGive'); }

  return { joinLobby, notifyNameChanged, toggleReady, retryConnection, callCambio, attemptMatch, chooseCardToGive,
    drawFromDeck, drawFromDiscard, discardDrawnCard, replaceHandCard, usePower, choosePowerTargets, choosePowerSwap, skipPower, finishPowerPeek };
}
