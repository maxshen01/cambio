# How Cambio handles a player action

Start at **Player** and follow a click through the [common command lifecycle](#common-command-lifecycle).
Then follow Player 4 as they [join the lobby](#joining-the-lobby) and
[ready up twice](#readying-up-from-lobby-to-first-turn).

## Architecture overview

**To read the code**, start at [App.jsx](client/src/App.jsx) and open
[useGameClient.js](client/src/game/useGameClient.js). This React hook owns the tab's
game state, sets up actions and listeners, and gives the UI four things to work with.

- `state` holds the facts this tab knows, such as the current phase and player list.
- `view` interprets those facts for display, including which seat belongs to you.
- `permissions` tells the UI which controls to enable.
- `actions` gives those controls functions to call, such as `toggleReady()`.

**To trace a click**, start at Player. The diagram shows how data moves at runtime.
Follow the solid arrows from the player to the server and back to the screen.
The dashed arrow is the server's private reply to the client that sent the command.

```mermaid
flowchart TD
    Player([Player]) -->|Clicks a control| UI

    subgraph Client["Client · one browser tab"]
        UI[User Interface] -->|Triggers| Actions[Actions]
        Actions -->|Submits request| Dispatcher[Command Dispatcher]
        Dispatcher -->|Request status| Hook[useGameClient]
        Listeners[Event Listeners] -->|Game updates| Hook
        Hook -->|State and action| Reducer[State Reducer]
        Reducer -->|Next state| Hook
        Hook -->|Current state| Selectors[Selectors]
        Selectors -->|View and permissions| UI
    end

    subgraph Server["Server · one shared room"]
        Handlers[Socket Handlers] -->|Calls| Logic[Game Logic]
        Logic -->|Updates| State[Game State]
        State -->|Supplies data| Views[Recipient Views]
        Views -->|Filtered data| Handlers
    end

    Dispatcher -->|Command| Handlers
    Handlers -->|Game events| Listeners
    Handlers -.->|Acknowledgement| Dispatcher

    style Player fill:#d1fae5,stroke:#059669,color:#064e3b
```

### Source directories

**Client** · [main.jsx](client/src/main.jsx) creates the tab's socket and renders the app.

| Directory | Where to look |
| --- | --- |
| [lobby/](client/src/lobby/) | Join form, seating and lobby readiness controls. |
| [board/](client/src/board/) | Hands, piles, target selection and controls during memorization and play. |
| [game/](client/src/game/) | Client state, commands, incoming game events and action eligibility. |
| [socket/](client/src/socket/) | Socket creation and connection diagnostics. Game listeners live in `game/`. |
| [advice/](client/src/advice/) | Which prompt, warning or error takes priority and how it appears. |
| [cards/](client/src/cards/) | Artwork loading and card movement animations. |
| [styles/](client/src/styles/) | Layout, appearance and motion styles. |

**Server** · [index.js](server/src/index.js) starts the server. [server.js](server/src/server.js) creates the shared room and registers handlers.

- [sockets/](server/src/sockets/) manages connections, replies and errors. [handlers/](server/src/sockets/handlers/) coordinates each command.
- [game/](server/src/game/) owns state and rules, including [turns/](server/src/game/turns/) for turn actions and powers, and [views/](server/src/game/views/) for recipient-specific data.
- [dev/](server/src/dev/) sets up repeatable deck orders for local playtesting.

### Component responsibilities

The client tables show the main calls to follow. Each component links to its source.
`dispatch` is the function inside `useGameClient` that passes an update to the reducer,
saves the result immediately for click handlers and asks React to render it.

#### Client coordination

| Component | What it does | Called by | Calls |
| --- | --- | --- | --- |
| [User Interface](client/src/App.jsx) | Chooses the lobby or board, then passes the player's view, permissions and callbacks to the screen. | React | `useGameClient`, Actions |
| [useGameClient](client/src/game/useGameClient.js) | Connects outgoing actions and incoming events to the same state through `dispatch`. On each render it calculates the view and permissions for the UI. | `App` | Actions and Event Listeners hooks, State Reducer, Selectors |
| [Actions](client/src/game/useGameActions.js) | Creates the callbacks behind the controls. For example, `toggleReady()` chooses between ready and unready before submitting the command. | `useGameClient` creates callbacks, UI invokes them | Selectors, Power Policy, Command Dispatcher |
| [Command Dispatcher](client/src/game/gameRequests.js) | Checks permission against the latest session state, locks further commands and tracks the private reply. A timeout closes the connection to avoid repeating a command. | Actions | Selectors, `dispatch`, send callback |
| [Event Listeners](client/src/game/useGameSocketEvents.js) | Registers and removes socket callbacks. An incoming event such as `dealComplete` becomes a client action such as `dealReceived`. | `useGameClient` sets up listeners, Socket.IO invokes them | `dispatch`, Session Control |
| [Session Control](client/src/game/sessionControl.js) | Creates the object that tracks the current socket, latest state and pending reply timer across renders. The dispatcher uses it to ignore late replies from an old connection. | `useGameClient`, Command Dispatcher, Event Listeners | Timer cancellation callback |

#### Client state and decisions

**The reducer changes what the tab knows. Selectors work out what that means.**
For example, a Ready click sets `readyPending`. The selector reads that flag and
returns `canReady: false` for both the button and the command check. It never needs
to compare the current state with a previous one.

| Component | What it does | Called by | Calls |
| --- | --- | --- | --- |
| [Client State](client/src/game/gameClientState.js) | Defines the fields and action types for one tab and supplies the initial values for a fresh session. | `useGameClient`, State Reducer | — |
| [State Reducer](client/src/game/gameClientReducer.js) | Takes the current state and one action. It handles simple changes directly and delegates larger updates to the transition functions. | `dispatch` | Client State, transition functions |
| [Game Transitions](client/src/game/gameTransitions.js) | Calculates the next board after deals, readiness, turns, draws, swaps and resets. It records movement details for [useCardMovements](client/src/cards/useCardMovements.js) to animate. | State Reducer | Match Transitions, Power Transitions, Power Policy |
| [Match Transitions](client/src/game/matchTransitions.js) | Keeps temporary card reveals separate from the hand and applies match outcomes, gifts and penalties. | State Reducer, Game Transitions | `sameSlot` in Power Policy |
| [Power Transitions](client/src/game/powerTransitions.js) | Updates the power prompt and stores temporary peek faces separately so closing a peek can clear them without changing the hand. | State Reducer, Game Transitions | Power Policy |
| [Selectors](client/src/game/gameSelectors.js) | Derives `view` and `permissions` from current facts. For example, it finds your seat by matching your private identity to the public player list. | `useGameClient`, Actions, Command Dispatcher | Power Policy |
| [Power Policy](client/src/game/powerPolicy.js) | Interprets shared power definitions for the current stage. Checks which players and occupied slots can be targeted and whether a selection is complete. | Board, Actions, Selectors, transitions | — |

#### Server

| Component | What it does |
| --- | --- |
| [Socket Handlers](server/src/sockets/handlers/) | Receive commands, call game rules, send events to the correct players and reply to the requester. |
| [Game Logic](server/src/game/) | Validates commands against the shared room and applies the rules even if a client skipped its own checks. |
| [Game State](server/src/game/state.js) | Holds the full room in memory, including the phase, turn, deck and private hands. |
| [Recipient Views](server/src/game/views/) | Build the data each player may receive. For example, a private deal omits the identities of hidden cards. |

## Common command lifecycle

1. **User Interface** — The player clicks Ready Up.
2. **Actions** — `toggleReady()` chooses the command for the current screen.
3. **Command Dispatcher** — `submit()` checks the connection and permissions, marks
   the request pending and lets the action send it. [useGameClient](client/src/game/useGameClient.js)
   updates the session immediately so a second click can't slip through before React renders.
4. **Socket Handlers** — The server receives the command and calls the relevant rule.
5. **Game Logic** — Validates the request and updates **Game State**.
6. **Socket Handlers** — Send events to the room or individual players, using
   **Recipient Views** to filter data such as hidden cards.
7. **Event Listeners** — Call `dispatch` in **useGameClient**, which runs the **State Reducer** and saves the next state.
8. **Selectors** — Derive the new view and permissions for the **User Interface**.
9. **Command Dispatcher** — Handles the private acknowledgement and releases the request lock.

**Events update the board. The acknowledgement settles the request.** The server
emits events before replying, without waiting for React to render. The deal can
appear while the request is still pending.

A validation rejection releases the lock privately for the requester. After ten
seconds without a valid reply, the client disconnects and offers reload. It avoids
retrying because the server may already have applied the command.

## Joining the lobby

Three players are seated. Player 4 enters a name to take the last seat.

```mermaid
sequenceDiagram
    actor P as Player 4
    participant C as Client
    participant S as Server
    participant O as Other players
    autonumber

    P->>C: Enter name and click Join
    C->>S: Request to join the lobby
    S->>S: Check the name and assign the last seat
    S-->>O: Share the updated lobby
    S-->>C: Share the same lobby
    S-->>C: Privately confirm the assigned identity
    C-->>P: Close the dialog and show the assigned seat
```

All four players see the full lobby. Player 4 can now click Ready Up.

### How joining maps to the code

| Steps | What happens | Relevant code |
| --- | --- | --- |
| 1–2 | Check the name locally and send `joinRoom`. | [joinLobby()](client/src/game/useGameActions.js) |
| 3 | Validate the name and allocate the vacant seat. | [joinPlayer()](server/src/game/lobby.js) |
| 4–5 | Add the socket to the room, then send one `playerJoined` broadcast to all four clients. | [registerJoinRoom()](server/src/sockets/handlers/joinRoom.js) |
| 6–7 | Store the private identity. The dialog closes when that identity matches a player in the roster. | [gameClientReducer()](client/src/game/gameClientReducer.js) and [selectGameClient()](client/src/game/gameSelectors.js) |

[Join test](server/test/lobby/lobby.integration.test.js) — The server broadcasts the roster before replying with the player's identity.

## Readying up from lobby to first turn

Player 4 clicks Ready Up last in both phases. The arrows follow Player 4's client.
Everyone receives the readiness and turn announcements. Each player gets a separate deal.

```mermaid
sequenceDiagram
    actor P as Player 4
    participant C as Client
    participant S as Server
    autonumber

    Note over P,S: Lobby · three players are ready
    P->>C: Click Ready Up
    C->>S: Confirm readiness
    S-->>C: Announce that Player 4 is ready
    S->>S: Deal four cards each and reset readiness
    S-->>C: Send Player 4 a private deal
    S-->>C: Acknowledge the request
    C-->>P: Show the bottom two cards

    Note over P,S: Memorization · the other three players have finished
    P->>C: Click Ready Up again
    C->>S: Confirm memorization is complete
    S-->>C: Announce that Player 4 is ready
    C-->>P: Hide the two opening cards
    S->>S: Choose a random starting player
    S-->>C: Announce the first turn
    S-->>C: Acknowledge the request
```

All cards are now facedown. The chosen player can draw first.

### How readiness maps to the code

| Steps | What happens | Relevant code |
| --- | --- | --- |
| 1–3 | Send `ready`, mark Player 4 ready and broadcast `playerReady`. | [toggleReady()](client/src/game/useGameActions.js) and [registerReady()](server/src/sockets/handlers/ready.js) |
| 4–5 | The fourth lobby confirmation starts memorization. Each private `dealComplete` omits hidden card IDs. | [dealIfReady()](server/src/game/setup.js) and [toDealView()](server/src/game/views/dealView.js) |
| 6–7 | The reply unlocks commands. The deal event independently reveals the two opening cards. | [submit()](client/src/game/gameRequests.js) and [applyDeal()](client/src/game/gameTransitions.js) |
| 8–11 | The same `ready` command now confirms memorization. Player 4's own `playerReady` notice hides their opening cards. | [readyPlayer()](server/src/game/setup.js) and [confirmReadiness()](client/src/game/gameTransitions.js) |
| 12–14 | Select the starter, broadcast `turnChanged` and acknowledge the request. Each tab starts the turn on the broadcast. | [startPlayIfReady()](server/src/game/setup.js) and [beginTurn()](client/src/game/gameTransitions.js) |

[Four-client test](client/test/lobby/lobby.integration.test.jsx) — Follow all four players from joining through the first turn.
[Setup tests](server/test/setup/setup.integration.test.js) check private deals and event order.
