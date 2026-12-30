# How Cambio handles a player action

Start with the [shared flow](#from-render-to-click-and-back). Use the
[component guide](#component-responsibilities) to find a function, or jump to
[card clicks](#how-card-clicks-work) to see how the board picks an action.

## From render to click and back

Start at **User Interface** for the first render or **Player** for a click.
Follow both paths into **State Update**. A request can change the local UI
before the server tells anyone what happened.

```mermaid
flowchart TD
    Player([Player]) -->|Clicks a control| UI
    subgraph Client["Client · one browser tab"]
        UI[User Interface] -->|Calls on render| Hook[Game Client]
        Hook -->|Reads| State[Client State]
        State -->|Current facts| Select[Selectors]
        Select -->|View and permissions| UI
        UI -->|Runs assigned callback| Actions[Actions]
        Actions -->|Submits command| Send[Command Dispatcher]
        Send -->|Pending or settled| Update[State Update]
        Events[Event Listeners] -->|Server event| Update
        Update -->|Current state and action| Reducer[State Reducer]
        Reducer -->|Returns next state| Update
        Update -->|Saves and schedules render| State
    end

    subgraph Server["Server · shared room"]
        Handlers[Socket Handlers] -->|Calls| Logic[Game Logic]
        Logic -->|Updates| Room[Game State]
        Room -->|Supplies data| Views[Recipient Views]
        Views -->|Filtered data| Handlers
    end

    Send -->|Socket command| Handlers
    Handlers -->|Game events| Events
    Handlers -.->|Private acknowledgement| Send
```

1. **Render the screen.** `App` calls `useGameClient`. On the first render React
   initializes the tab's state. The hook sets up actions and socket listeners
   that share one local update function, `dispatch`. The UI assigns callbacks to controls.
2. **Run a callback.** Clicking Ready Up runs `toggleReady()`. It calls `submit()`,
   which checks permissions and dispatches `readyRequested` before sending `ready`.
   The client locks further requests while it waits. It also calls dispatch to update the
   client gameState with information of a ready being requested, so the frontend can make
   the necessary changes.
3. **Handle the server's response.** The server marks the player ready and broadcasts
   `playerReady`. Every seated tab's listener dispatches `readinessReceived`.
   After emitting any resulting events, the server privately acknowledges the command.
   Only the requester's callback dispatches `commandAcknowledged` to release the lock.
4. **Apply each update.** Every `dispatch` above runs the reducer with the latest
   state and an action. It saves the result immediately for other callbacks and
   asks React to render with the new state. This happens at each dispatch, even
   before the command leaves the tab.
5. **Render with current facts.** When React renders `App` again, `useGameClient`
   reads the retained state. `selectGameClient` derives what to show and enable.
   React can batch updates, so three dispatches needn't produce three renders.

**Why separate the event from the reply?** Another player can ready up without
you clicking anything. Your tab needs the event to update their seat. Only their
tab has a pending request to settle. A private rejection releases that lock too.
After ten seconds without a valid reply, the client disconnects and offers reload
because the server may already have applied the command.

### Source directories

**Client** · [main.jsx](client/src/main.jsx) creates the tab's socket and renders the app.

| Directory                     | Where to look                                                               |
| ----------------------------- | --------------------------------------------------------------------------- |
| [lobby/](client/src/lobby/)   | Join form, seating and lobby readiness controls.                            |
| [board/](client/src/board/)   | Hands, piles, target selection and controls during memorization and play.   |
| [game/](client/src/game/)     | Client state, commands, incoming game events and action eligibility.        |
| [socket/](client/src/socket/) | Socket creation and connection diagnostics. Game listeners live in `game/`. |
| [advice/](client/src/advice/) | Which prompt, warning or error takes priority and how it appears.           |
| [cards/](client/src/cards/)   | Artwork loading and card movement animations.                               |
| [styles/](client/src/styles/) | Layout, appearance and motion styles.                                       |

**Server** · [index.js](server/src/index.js) starts the server. [server.js](server/src/server.js) creates the shared room and registers handlers.

- [sockets/](server/src/sockets/) manages connections, replies and errors. [handlers/](server/src/sockets/handlers/) coordinates each command.
- [game/](server/src/game/) owns state and rules, including [turns/](server/src/game/turns/) for turn actions and powers, and [views/](server/src/game/views/) for recipient-specific data.
- [dev/](server/src/dev/) sets up repeatable deck orders for local playtesting.

## Component responsibilities

### Client

#### User Interface — [App.jsx](client/src/App.jsx) · `App()`

Chooses the join dialog, waiting table or board. The screen receives the data to display,
the permissions to enable controls and the functions those controls should run.

```jsx
const { state, view, permissions, actions } = useGameClient(socket);
```

#### Game Client — [useGameClient.js](client/src/game/useGameClient.js) · `useGameClient()`

Its main responisibility is to initialise and update the react state when changes to the state are made. It calculates what the views and permissions are, and returns these for the jsx to use.

We can think of it as the main workflow coordinator in the code.

the dispatch function is also defined in here, which calls **State Update**

```js
const { view, permissions } = selectGameClient(state);
useGameSocketEvents(socket, dispatch, session);
const actions = useGameActions({ socket, dispatch, session });
```

#### Client State — [gameClientState.js](client/src/game/gameClientState.js) · `initialGameClientState()`

This is the default state used for a refresh of the ui, or when a new tab is opened.

#### Actions — [useGameActions.js](client/src/game/useGameActions.js) · `useGameActions()`

Creates the callbacks used by the UI. For example, `toggleReady()` chooses
`ready` or `unready` and gives `submit()` a callback that emits that command.

#### Command Dispatcher — [gameRequests.js](client/src/game/gameRequests.js) · `createCommandDispatcher()` → `submit()`

Checks the latest permissions, locks the request and tracks its private reply.
The Ready path below shows where the local update happens relative to sending
the command. The excerpt omits the timer and reply handling.

```js
// Inside submit(), for ready or unready
dispatch({ type: "readyRequested" });
// Later, invoke the send callback supplied by the action
send((result) => {
    /* handle the acknowledgement */
});
```

#### Event Listeners — [useGameSocketEvents.js](client/src/game/useGameSocketEvents.js) · `useGameSocketEvents()`

The hook registers and removes the same set of callbacks. To trace a message,
find its name in [gameEventHandlers.js](client/src/game/gameEventHandlers.js)
inside `createGameEventHandlers()`. For example, `playerReady` calls `onMark()`,
which dispatches `readinessReceived`.

Essentially, useGameSocketsEvents.js is used for setup and cleanup of event listeners, while gameEventHandlers defines the functions that run for each event listener.

#### State Update — [useGameClient.js](client/src/game/useGameClient.js) · `dispatch()`

Applies local and server updates through the same function. Saving the result
in the session first lets a rapid second click see the pending request before
React has disabled the button.

```js
const next = gameClientReducer(session.current.state, action);
session.current.state = next;
setState(next);
```

#### State Reducer — [gameClientReducer.js](client/src/game/gameClientReducer.js) · `gameClientReducer()`

Calculates the next state from the current state and one action. For example,
`readyRequested` sets `readyPending`, while `readinessReceived` updates the
player's actual ready mark. The reducer returns the result to `dispatch`.

gameClientReducer is a switch statement that runs the right function, found in any of the transition files, e.g. matchingTransition.js. these files return the right state for the game state based on the action that was called.

#### Selectors — [gameSelectors.js](client/src/game/gameSelectors.js) · `selectGameClient()`

Answers questions about the current state without comparing it to a previous
render. Whose seat is mine? The answer goes into `view.localPlayer`. Can I click
Ready? A pending request makes `permissions.canReady` false. Both the button
and the command dispatcher use that permission.

### Server

These examples follow Ready through the server when the fourth confirmation triggers a deal.

#### Socket Handlers — [ready.js](server/src/sockets/handlers/ready.js) · `registerReady()`

Registers the callbacks for `ready` and `unready`. On a new ready mark the handler
broadcasts the change, checks for a phase change and sends any resulting events before replying.

#### Game Logic — [setup.js](server/src/game/setup.js) · `readyPlayer()` and `dealIfReady()`

Checks the seat and phase, marks the player ready and deals only when all four
connected players are ready at the waiting table or after scoring. The server enforces these rules independently of the UI.

#### Game State — [state.js](server/src/game/state.js) · `createGameState()`

Creates the shared room in memory. The server keeps the full deck, every hand,
the current phase and turn here. Each tab receives only its permitted information.

#### Recipient Views — [dealView.js](server/src/game/views/dealView.js) · `toDealView()`

Builds a separate deal for each player. Only that player's bottom two cards
include face identities. The other slots carry position and visibility information.

## How card clicks work

**During rendering, the board decides what a click will mean.** When the player
clicks, React runs the callback already attached to that card.

1. GameBoard is part of app, and is one of the jsx components initialised.
2. [GameBoard](client/src/board/GameBoard.jsx) receives `view`, `permissions` and
   `actions` from `App`. The selectors supply a general `handMode`, such as `replace`.
3. [PlayerHand](client/src/board/PlayerHand.jsx) asks `slotFor()` about each position.
   It calls `resolveSlot()` in [useBoardInteractions.js](client/src/board/useBoardInteractions.js).
   Inside it, `interactionFor()` checks occupancy, ownership, permissions and any
   active power selection to choose a callback for that particular slot.
4. [HandSlot](client/src/board/HandSlot.jsx) attaches the callback to the button.
   Disabled slots have no callback. A card with no interaction renders as an image.

```jsx
<button disabled={!enabled} onClick={onAction}>
    {image}
</button>
```

**Example — replace your third card.** After a draw, an eligible slot gets
`() => actions.replaceHandCard(3)`. Clicking runs that function, which checks
the slot and calls `submit()` with the `swapDrawnCard` command. From here the
[shared flow](#from-render-to-click-and-back) continues at step 2.

[CardPiles](client/src/board/CardPiles.jsx) receives callbacks directly from
`GameBoard`. Hand cards use the per-slot decision above.

| What you click                | Action when enabled                                          |
| ----------------------------- | ------------------------------------------------------------ |
| Deck or discard pile          | `drawFromDeck()` or `drawFromDiscard()`                      |
| Drawn card                    | `discardDrawnCard()` or `usePower()` when a power is offered |
| Your card while replacing     | `replaceHandCard(slot)`                                      |
| A card while matching         | `attemptMatch(target)`                                       |
| Your card while giving a gift | `chooseCardToGive(target)`                                   |
| A power target                | `selectTarget(target)` collects the selection                |
| A revealed card during a peek | `finishPowerPeek()`                                          |

### Why the first Jack click sends nothing

After activating a Jack, [usePowerSelection.js](client/src/board/usePowerSelection.js)
stores the first target locally so the board can highlight it. Clicking it again
deselects it. Selecting a second card from a different hand completes the pair.
Only then does `selectTarget()` call `choosePowerTargets()`, which validates the
pair and submits the command through the same dispatcher.
