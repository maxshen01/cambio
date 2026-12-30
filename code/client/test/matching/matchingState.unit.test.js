// Client matching state is independent of baseline hand faces and ordinary drawn cards.
import { expect, it } from 'vitest';
import { gameClientReducer as reduce } from '../../src/game/gameClientReducer.js';
import { selectGameClient } from '../../src/game/gameSelectors.js';
import { activeClientState as active, powerDraw, activation, cards, players } from '../helpers/powerClient.js';
import { gameplayRequested } from '../helpers/gameplayRequest.js';

const ref = (playerId = 'p2', handSlotId = 1) => ({ playerId, handSlotId });
const flip = (target = ref()) => ({ type: 'matchFlipReceived', card: { ...target, faceUp: true, cardId: 5 } });
const result = (outcome = 'wrong', whoFlipped = 'p1', target = ref(), giftRequired = false) => ({
  type: 'matchResultReceived', notice: { target, whoFlipped, outcome, giftRequired,
    ...(outcome === 'won' ? { discardTop: { cardId: 5 } } : {}) },
});
const penalty = (target = ref('p1', 5)) => ({ type: 'penaltyCardReceived', notice: { target, card: { ...target, faceUp: false, cardId: 99 } } });
const request = (action = 'attemptMatch', target = ref()) => gameplayRequested({ action, target });

it.each(['p1', 'p2'])('places %s’s last matched card facedown without renewing match attempts', playerId => {
  const target = ref(playerId);
  let state = { ...active(), turnPlayerId: playerId, discardTop: { cardId: 18 },
    cards: cards.filter(card => card.playerId !== playerId || card.handSlotId === 1) };
  state = reduce(reduce(state, flip(target)), result('won', playerId, target));
  if (playerId === 'p1') state = reduce(state, gameplayRequested({ action: 'drawCard', source: 'discard' }));
  state = reduce(state, { type: 'drawnCardReceived', card: {
    playerId, source: 'discard', faceUp: true, cardId: 5, availablePower: null, placedHandSlotId: 1,
  } });
  expect(state.cards.filter(card => card.playerId === playerId)).toEqual([{ ...target, faceUp: false }]);
  expect(state).toMatchObject({ drawnCard: null, matchFlips: [], awaitingTurn: true, pendingRequest: playerId === 'p1' ? { action: 'drawCard', source: 'discard' } : null });
  expect(selectGameClient(state).permissions).toMatchObject({ canDraw: false, canReplace: false });
  state = reduce(state, { type: 'discardPileReceived', top: { cardId: 18 } });
  expect(state).toMatchObject({ matchAttempted: playerId === 'p1', discardTop: { cardId: 18 }, movement: null });
});

it.each(['won', 'wrong', 'sameRankNoEffect', 'ineligible'])('%s consumes only the matching player allowance and preserves the pending card/source', outcome => {
  const before = { ...reduce(active('p2'), { type: 'drawnCardReceived', card: powerDraw('selfPeek', 'p2') }), discardTop: { cardId: outcome === 'wrong' ? 4 : 18 } };
  const state = reduce(reduce(before, flip()), result(outcome, 'p2'));
  expect(state.matchAttempted).toBe(true);
  expect(state.drawnCard).toBe(before.drawnCard);
  expect(state.discardTop).toEqual(outcome === 'won' ? { cardId: 5 } : before.discardTop);
  expect(state.powerPeekTargets).toBe(before.powerPeekTargets);
  expect(state.cards).toHaveLength(outcome === 'won' ? 15 : 16);
  expect(state.cards.every(card => !card.faceUp && !('cardId' in card))).toBe(true);
  expect(state.matchFlips[0].card.cardId).toBe(5);
  expect(state.matchFeedback.result.whoFlipped).toBe('p2');
  expect(selectGameClient(state).permissions.canMatch).toBe(false);
});

it.each(['missing', 'expired', 'different'])('uses the server discard when the reveal is %s', mode => {
  const target = ref('p1');
  let state = reduce(active(), request('attemptMatch', target));
  if (mode !== 'missing') state = reduce(state, flip(target));
  if (mode === 'expired') state = reduce(state, { type: 'matchRevealExpired', id: state.matchFlipId });
  const win = result('won', 'p1', target);
  win.notice.discardTop = { cardId: 17 };
  state = reduce(state, win);
  expect(state).toMatchObject({ discardTop: { cardId: 17 }, matchAttempted: true, pendingRequest: { action: 'attemptMatch' } });
  expect(state.cards.some(c => c.playerId === 'p1' && c.handSlotId === 1)).toBe(false);
  expect(state.matchFeedback.result.outcome).toBe('won');
});

it('another player winning with the same face preserves an earlier attempt and the held power offer', () => {
  const offer = reduce(active(), { type: 'drawnCardReceived', card: powerDraw() });
  expect(offer.powerPrompt).toBeTruthy();
  const before = { ...offer, matchAttempted: true, discardTop: { cardId: 5 } };
  const state = reduce(reduce(before, flip()), result('won', 'p2'));
  expect(state.discardTop).toEqual({ cardId: 5 });
  expect(state.drawnCard).toBe(before.drawnCard);
  expect(state.powerPrompt).toBe(before.powerPrompt);
  expect(state.matchAttempted).toBe(true);
  expect(state.awaitingTurn).toBe(before.awaitingTurn);
});

it('only a new discard resets allowances; identical faces reset, draws/exposed tops and turn changes do not', () => {
  let state = reduce(reduce(active(), flip()), result());
  state = reduce(state, { type: 'turnChanged', playerId: 'p1' });
  expect(state.matchAttempted).toBe(true);
  state = reduce(state, { type: 'drawnCardReceived', card: { playerId: 'p1', source: 'discard', faceUp: true, cardId: 4, availablePower: null } });
  const held = state.drawnCard;
  state = reduce(state, { type: 'discardPileReceived', top: { cardId: 4 } });
  expect(state.matchAttempted).toBe(true);
  expect(state.drawnCard).toBe(held);
  state = reduce(state, { type: 'cardSwapReceived', notice: { kind: 'drawn', target: ref('p1') } });
  state = reduce(state, { type: 'discardPileReceived', top: { cardId: 4 } });
  expect(state.matchAttempted).toBe(false);
});

it('an emptied discard preserves allowance and pending source until replacement', () => {
  let state = { ...active(), matchAttempted: true };
  state = reduce(state, { type: 'drawnCardReceived', card: { playerId: 'p1', source: 'discard', faceUp: true, cardId: 4, availablePower: null } });
  state = reduce(state, { type: 'discardPileReceived', top: null });
  expect(state.matchAttempted).toBe(true);
  expect(state.drawnCard.source).toBe('discard');
  expect(selectGameClient(state).permissions.canMatch).toBe(false);
});

it('a null pile update without a held card is not a newly discarded card', () => {
  const state = reduce({ ...active(), matchAttempted: true }, { type: 'discardPileReceived', top: null });
  expect(state.matchAttempted).toBe(true);
  expect(selectGameClient(state).permissions.canMatch).toBe(false);
});

it('public settlement blocks turns, gives only the winner a prompt, and survives unrelated penalties', () => {
  let state = reduce(reduce(active(), flip()), result('won', 'p3', ref(), true));
  expect(state.pendingMatch).toMatchObject({ matcherPlayerId: 'p3', recipientPlayerId: 'p2', stage: 'awaitingGift' });
  expect(selectGameClient(state).view.giftPrompt).toBeNull();
  expect(selectGameClient(state).permissions).toMatchObject({ canDraw: false, canMatch: true, canGive: false });
  state = reduce(state, penalty(ref('p2')));
  expect(state.pendingMatch.stage).toBe('awaitingGift');
  const owner = { ...state, identity: { playerId: 'p3', seatId: 3 }, matchAttempted: true };
  expect(selectGameClient(owner).view.giftPrompt).toEqual({ recipientPlayerId: 'p2' });
  expect(selectGameClient(owner).permissions).toMatchObject({ canGive: true, canMatch: false });
});

it('a gift moves cards facedown and waits for its own final penalty before clearing settlement', () => {
  let state = reduce(reduce(active(), flip()), result('won', 'p1', ref(), true));
  state = reduce(state, request('chooseCardToGive', ref('p1')));
  const from = ref('p1'); const to = ref();
  state = reduce(state, { type: 'cardGivenReceived', notice: { from, to, card: { ...to, faceUp: false, cardId: 88 } } });
  expect(state.cards.find(card => card.playerId === 'p1' && card.handSlotId === 1)).toBeUndefined();
  expect(state.cards.find(card => card.playerId === 'p2' && card.handSlotId === 1)).toEqual({ ...to, faceUp: false });
  expect(state.matchFlips).toEqual([]);
  expect(state.pendingMatch.stage).toBe('awaitingPenalty');
  expect(selectGameClient(state).view).toMatchObject({ giftPrompt: null, awaitingGiftPenalty: true });
  expect(selectGameClient(state).permissions.canGive).toBe(false);
  expect(state.pendingRequest.action).toBe('chooseCardToGive');
  state = reduce(state, penalty(ref('p4', 5)));
  expect(state.pendingRequest.action).toBe('chooseCardToGive');
  state = reduce(state, penalty(ref('p2', 5)));
  expect(state.pendingMatch).toBeNull();
  expect(selectGameClient(state).view.awaitingGiftPenalty).toBe(false);
  expect(state.pendingRequest.action).toBe('chooseCardToGive');
  state = reduce(state, { type: 'commandAcknowledged' });
  expect(state.pendingRequest).toBeNull();
  expect(state.matchAttempted).toBe(true);
  expect(selectGameClient(state).permissions.canDraw).toBe(true);
});

it('wrong match locks through its penalty; only its acknowledgement releases it', () => {
  let state = reduce(active(), request());
  state = reduce(reduce(state, flip(ref('p3'))), result('ineligible', 'p4', ref('p3')));
  state = reduce(state, { type: 'handLimitWarningReceived', notice: { cardCount: 8, maxCards: 8 } });
  expect(state.pendingRequest.action).toBe('attemptMatch');
  state = reduce(reduce(state, flip()), result());
  expect(state.pendingRequest.action).toBe('attemptMatch');
  state = reduce(state, penalty(ref('p4', 5)));
  expect(state.pendingRequest.action).toBe('attemptMatch');
  state = reduce(state, penalty());
  expect(state.pendingRequest.action).toBe('attemptMatch');
  state = reduce(state, { type: 'commandAcknowledged' });
  expect(state.pendingRequest).toBeNull();
});

it('a rejected attempt releases its request without consuming allowance or revealing a face', () => {
  const before = active();
  const requested = reduce(before, request());
  const rejected = reduce(requested, { type: 'commandRejected', error: { code: 'INVALID_MATCH_TARGET', message: 'Retry' } });
  expect(rejected.cards).toBe(before.cards);
  expect(rejected.matchFlips).toEqual([]);
  expect(rejected.matchAttempted).toBe(false);
  expect(rejected.pendingRequest).toBeNull();
  expect(selectGameClient(rejected).permissions.canMatch).toBe(true);
});

it('expired reveals cannot clear a newer reveal or a different card in a reused slot', () => {
  let state = reduce(active(), flip());
  const oldId = state.matchFlips[0].id;
  state = reduce(state, flip());
  const currentId = state.matchFlips[0].id;
  state = reduce(state, { type: 'matchRevealExpired', id: oldId });
  expect(state.matchFlips[0].id).toBe(currentId);
  state = reduce(state, penalty(ref()));
  expect(state.matchFlips).toEqual([]);
  const before = state.cards;
  state = reduce(state, { type: 'matchRevealExpired', id: currentId });
  expect(state.cards).toBe(before);
  expect(state.cards.find(card => card.playerId === 'p2' && card.handSlotId === 1).faceUp).toBe(false);
});

it.each(['abort', 'deal', 'loss'])('clears matching fields and ignores late notifications after %s', boundary => {
  let state = reduce(reduce(active(), flip()), result('won', 'p1', ref(), true));
  state = reduce(state, request('chooseCardToGive', ref('p1')));
  const actions = {
    abort: { type: 'gameAborted', notice: { reason: 'SERVER_ERROR', lobby: { players } } },
    deal: { type: 'dealReceived', dealId: 1, cards },
    loss: { type: 'connectionLost' },
  };
  state = reduce(state, actions[boundary]);
  expect(state).toMatchObject({ matchAttempted: false, pendingMatch: null, matchFlips: [], matchFeedback: null, pendingRequest: null, handLimitWarning: null });
  for (const action of [flip(), result(), penalty(), { type: 'handLimitWarningReceived', notice: { cardCount: 8, maxCards: 8 } }]) expect(reduce(state, action)).toBe(state);
});

it('does not mix match flips with power peek buffers or allow matching through activated powers', () => {
  const offered = reduce(active(), { type: 'drawnCardReceived', card: powerDraw() });
  const revealed = reduce(offered, { type: 'powerActivated', notice: activation() });
  const state = reduce(revealed, { type: 'powerPeekResult', notice: { targets: [{ ...ref('p1'), faceUp: true, cardId: 7 }] } });
  expect(state.powerPeekTargets).toHaveLength(1);
  expect(reduce(state, flip())).toBe(state);
  expect(selectGameClient(state).permissions.canMatch).toBe(false);
});

it('clears the hand-limit warning on a local winning removal and keeps reveal IDs unique across rounds', () => {
  let state = { ...active(), handLimitWarning: { cardCount: 8, maxCards: 8 } };
  state = reduce(reduce(state, flip(ref('p1'))), result('won', 'p1', ref('p1')));
  expect(state.handLimitWarning).toBeNull();
  const oldId = state.matchFlipId;
  state = reduce(state, { type: 'gameAborted', notice: { reason: 'SERVER_ERROR', lobby: { players } } });
  state = reduce(state, { type: 'dealReceived', dealId: 1, cards });
  state = reduce(state, { type: 'turnChanged', playerId: 'p1' });
  state = reduce(state, { type: 'discardPileReceived', top: { cardId: 4 } });
  state = reduce(state, flip());
  expect(state.matchFlipId).toBeGreaterThan(oldId);
  expect(reduce(state, { type: 'matchRevealExpired', id: oldId })).toBe(state);
});
