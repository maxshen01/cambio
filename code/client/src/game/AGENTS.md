# Game state architecture

Follow the closest existing feature when extending the client. See
[Architecture.md](../../../Architecture.md) for the client and server data flow.

## State and transitions

- `gameClientState.js` defines state fields, internal action types and initial values.
- `gameClientReducer.js` routes actions. Keep each new gameplay case to a single
  named transition call, such as `return beginTurn(state, action.playerId)`.
- Transition functions validate incoming updates and return the next immutable
  state. Return the original state for ignored updates. Keep React, socket calls,
  logging and timers outside transitions.
- `gameTransitions.js` handles setup, ordinary turns and round resets.
  `powerTransitions.js` handles power stages and private peeks.
  `matchTransitions.js` handles flips, results, gifts and penalties.
  `cambioTransitions.js` handles Cambio declarations and entry into final grace.
  `commandTransitions.js` applies acknowledgements, rejections and timeouts.
  Group related transitions in the same module.

## Incoming events

- `useGameSocketEvents.js` owns listener registration and subscription cleanup.
- In `gameEventHandlers.js`, keep the registration object limited to delegation,
  such as `turnChanged: notice => onTurn(sub, notice)`. Named handlers check the
  subscription, translate payloads into internal actions, dispatch them and
  handle event-specific timers and logging.

## Derived state

- Keep `gameSelectors.js` pure. Derive shared facts in `selectGameContext()`.
- Use `selectGameView()` and `selectPermissions()` to compose results. Put
  feature-specific display logic and eligibility checks in named helpers,
  following `selectPowerView()` and `selectPowerPermissions()`.
- Reuse the same permissions for UI controls and outgoing command guards.
- `powerPolicy.js` applies shared power definitions to prompts and visible slots.
  Keep target selection rules here so the board and outgoing actions agree.

## Outgoing actions

- `useGameActions.js` defines player actions, validates selections, constructs
  payloads and submits requests through the shared dispatcher.
- `gameRequests.js` checks permissions against the latest state, locks requests,
  tracks private replies and dispatches command outcomes.

## Composition and session lifecycle

- `useGameClient.js` composes state, dispatch, selectors and hooks. Keep
  feature-specific gameplay logic in the modules above.
- `sessionControl.js` holds the synchronous state reference and connection
  guards. Use its cancellation helper to clear pending acknowledgement timers.
