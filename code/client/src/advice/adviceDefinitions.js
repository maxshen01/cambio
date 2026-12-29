// Edit board messages and their triggers here. The first matching rule in each list wins.
/**
 * @typedef {import('../game/gameClientState.js').GameClientState} State
 * @typedef {{ playerId: string, prompt: State['powerPrompt'], gift: NonNullable<State['pendingMatch']>['stage'] | null,
 *   grace: State['finalMatchGrace'], settling: boolean, attempted: boolean, hasDiscard: boolean,
 *   recipientName: string, feedback: State['matchFeedback'], warning: State['handLimitWarning'], error: State['error'] }} Context
 * @typedef {{ id: string, when: (context: Context) => boolean, message: string | ((context: Context) => string) }} Rule
 * @typedef {Rule & { title: string }} Instruction
 * @typedef {Rule & { type: 'error' | 'warning' | 'feedback', duration: number }} Notification
 */
import { getPowerSelectionPolicy } from '../game/powerPolicy.js';

/** @param {NonNullable<State['powerPrompt']>['power']} power */
const offered = power => (/** @type {Context} */ { prompt }) =>
  prompt?.stage === 'awaitingChoice' && prompt.power === power;

/** @param {NonNullable<State['powerPrompt']>['power']} power */
const selecting = power => (/** @type {Context} */ { prompt }) =>
  prompt?.stage === 'awaitingTargets' && prompt.power === power;

/** @param {Context} context */
function finalMatchMessage({ grace, attempted, hasDiscard }) {
  const seconds = (grace?.durationMs ?? 0) / 1000;
  const duration = `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  if (!hasDiscard) return `${duration}. There’s no discard to match.`;
  if (attempted) return `${duration}. You’ve used your match attempt.`;
  return `${duration} to match the top discard.`;
}

/** @type {Instruction[]} */
export const instructions = [
  // A mandatory gift takes precedence over the current power.
  {
    id: 'giveCard', when: ({ gift }) => gift === 'awaitingGift',
    title: 'Give a card', message: ({ recipientName }) => `Choose one of your cards to give to ${recipientName}.`,
  },

  {
    id: 'finalMatch', when: ({ grace }) => grace?.expired === false,
    title: 'Last chance to match', message: finalMatchMessage,
  },
  {
    id: 'settling', when: ({ grace, settling }) => Boolean(grace?.expired && settling),
    title: 'Time’s up', message: 'Waiting for the last match to resolve.',
  },
  {
    id: 'finalMatchComplete', when: ({ grace }) => Boolean(grace?.expired),
    title: 'Final matching complete', message: '',
  },

  // Target selection, including the optional swap after a queen or king peek.
  {
    id: 'swapTargets', when: ({ prompt }) => (prompt?.stage === 'awaitingTargets' || prompt?.stage === 'awaitingSwap')
      && getPowerSelectionPolicy(prompt)?.kind === 'swap',
    title: 'Choose cards to swap', message: 'Select two cards belonging to different players.',
  },
  {
    id: 'selfTarget', when: selecting('selfPeek'),
    title: 'Choose a card', message: 'Select one of your cards to reveal.',
  },
  {
    id: 'opponentTarget', when: selecting('opponentPeek'),
    title: 'Choose a card', message: "Select one opponent's card to reveal.",
  },
  {
    id: 'queenTarget', when: selecting('onePeekSwap'),
    title: 'Choose a card', message: 'Select one card from any hand.',
  },
  {
    id: 'kingTargets', when: selecting('twoPeekSwap'),
    title: 'Choose two cards', message: 'Select two different cards from any hands.',
  },

  {
    id: 'finishPeek', when: ({ prompt }) => prompt?.stage === 'viewingPeek'
      && getPowerSelectionPolicy(prompt)?.kind === 'peek',
    title: 'Finish your peek', message: ({ prompt }) => prompt?.power === 'twoPeekSwap'
      ? 'Click either revealed card to finish your peek.'
      : 'Click the revealed card again to finish your peek.',
  },

  // Power offers.
  {
    id: 'selfPeek', when: offered('selfPeek'),
    title: 'Peek at your card', message: 'Peek at one of your own cards.',
  },
  {
    id: 'opponentPeek', when: offered('opponentPeek'),
    title: "Peek at an opponent's card", message: "Peek at one opponent's card.",
  },
  {
    id: 'blindSwap', when: offered('blindSwap'),
    title: 'Blind swap', message: 'Swap two cards belonging to different players.',
  },
  {
    id: 'blackQueen', when: offered('onePeekSwap'),
    title: 'Black Queen', message: 'Peek at one card, then optionally swap two cards.',
  },
  {
    id: 'blackKing', when: offered('twoPeekSwap'),
    title: 'Black King', message: 'Peek at two cards, then optionally swap two cards.',
  },
];

/** @param {NonNullable<State['matchFeedback']>['result']['outcome']} outcome */
const localMatch = outcome => (/** @type {Context} */ { feedback, playerId }) =>
  feedback?.result.whoFlipped === playerId && feedback.result.outcome === outcome;

/** @type {Notification[]} */
export const notifications = [
  {
    id: 'rejection', type: 'error', duration: 6000, when: ({ error }) => Boolean(error),
    message: ({ error }) => error?.message ?? '',
  },
  {
    id: 'handLimit', type: 'warning', duration: 6000, when: ({ warning }) => Boolean(warning),
    message: 'You have 8 cards. Receiving another will disconnect you and end the game.',
  },
  // Only the attempting player needs an explanation for an unsuccessful match.
  {
    id: 'wrong', type: 'feedback', duration: 3000, when: localMatch('wrong'),
    message: 'Incorrect match. You receive a penalty card.',
  },
  {
    id: 'matched', type: 'feedback', duration: 3000, when: localMatch('sameRankNoEffect'),
    message: 'This discard has already been matched.',
  },
  {
    id: 'exposed', type: 'feedback', duration: 3000, when: localMatch('ineligible'),
    message: 'An uncovered discard cannot be matched.',
  },
];
