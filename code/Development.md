# Development

Shared setup, commands, diagnostics, and documentation maintenance for Cambio. Package commands below run from the named package directory in PowerShell; use `npm.cmd` on Windows.

## Stack and setup

The server uses Node.js, JavaScript, and Socket.IO. The client uses React, Vite, CSS, and socket.io-client. State is in memory; there is no database, stored player account, or persistent statistics. Hosting can be a simple service such as Render or Fly.io; hosting complexity is not a product priority.

Install Node.js and npm compatible with the dependencies' declared engines and the scripts in [client package.json](client/package.json) and [server package.json](server/package.json). The repository does not pin a Node version. Server commands require Node's `--env-file` support and test-file glob support. Install each package's dependencies separately:

```powershell
cd code/server
npm.cmd install
```

```powershell
cd code/client
npm.cmd install
```

Paths in these two examples start at the repository root; use separate terminals or return to the root before the second example. The package lockfiles record dependency versions. The server tests explicitly depend on socket.io-client as a development dependency.

Create `code/server/.env` locally if it is missing; an empty file is sufficient for defaults. It is ignored by Git. The server's start script reads it with `--env-file=.env`; running without that file fails before startup. Do not copy real environment values or secrets into documentation.

## Running locally

### Final matching window

Set `FINAL_MATCH_GRACE_MS=3000` in `code/server/.env` for a three-second window. Restart the server after editing. Both `npm.cmd start` and `npm.cmd run dev` use this setting. Missing or blank values default to 1000 ms. Invalid values stop startup. Use a positive whole number of milliseconds.

The server sends the configured duration to all players when grace begins. Automated tests create their own rooms independently of the local setting.

### Development bots

Set `BOT_COUNT=3` in `code/server/.env` and run `npm.cmd run dev` from `code/server` to leave one seat for a human. Restart after changing the count. Use 0 to 3 bots. Missing or blank values disable bots, and invalid values stop development startup. Ordinary `npm.cmd start` ignores this setting.

Bots join automatically, ready up, confirm memorization and take ordinary turns. Allow 1.5–3 seconds for each draw and another 1.5–3 seconds for the bot to resolve it. A human must call Cambio to end the game.

### Development deck ordering

For predictable manual card draws, add this to `code/server/.env` and run `npm.cmd run dev` from `code/server`:

```dotenv
PLAYTEST_TOP_CARDS=jack,7,queen_of_spades
```

The list specifies the first deck draws **after the 16 opening hand cards are dealt**, first entry first. It reapplies on every fresh deal, including after a replacement or aborted game. The starter remains random, and ordinary discard draws and deck refills still apply.

Use comma-separated ranks (`ace`, `2`–`10`, `jack`, `queen`, `king`, `joker`) or exact faces such as `jack_of_hearts`, `7_of_clubs`, `black_joker`, or `red_joker`. Names are case-insensitive and surrounding whitespace is ignored. Bare ranks accept any available suit; repeated entries reserve separate physical cards. Exact faces are reserved first so a bare rank cannot consume a later exact request. The deck still contains its original 108 cards.

Missing or blank configuration uses normal shuffling. Invalid entries, unavailable quantities, and lists longer than 92 cards stop development startup with an error. Restart the server after editing `.env`. The ordinary `npm.cmd start` command ignores this setting, and development playtesting mode refuses to start with `NODE_ENV=production`. No client controls expose deck configuration.

### Server and client startup

In `code/server`:

```powershell
npm.cmd start
```

In a second terminal in `code/client`:

```powershell
npm.cmd run dev
```

The server defaults to port 3000. Open the URL Vite prints, normally `http://localhost:5173`; each tab creates a separate Socket.IO connection. Enter a name and choose **Join lobby**. The Vite proxy forwards `/socket.io` to `http://localhost:3000` with WebSocket support. If you change the server port, adjust the proxy target in [vite.config.js](client/vite.config.js) as well; there is no separate server-URL environment variable in the current client.

### Environment and diagnostics

| Variable            | Package | Meaning                                                           |
| ------------------- | ------- | ----------------------------------------------------------------- |
| `PORT`              | Server  | Listening port; defaults to 3000.                                 |
| `SOCKET_DEBUG`      | Server  | Set to `1` to enable routine Socket.IO diagnostics.               |
| `VITE_SOCKET_DEBUG` | Client  | Set to `1` when starting Vite to enable client event diagnostics. |

In `code/server`:

```powershell
$env:SOCKET_DEBUG='1'
npm.cmd start
```

In `code/client`:

```powershell
$env:VITE_SOCKET_DEBUG='1'
npm.cmd run dev
```

Server diagnostic lines include a timestamp, socket ID, event name, outcome, and small metadata. Client console diagnostics include event names, outcomes, seat IDs, and player counts. Use the existing [server logger](server/src/sockets/log.js) and [client logger](client/src/socket/log.js); omit display names, incoming payload contents, and full event payloads. Unexpected server errors are logged even when routine diagnostics are off. No server log file is created.

### Socket.IO inspection with Postman

Create a **Socket.IO** request to `ws://localhost:3000` (or your configured port). Set the event name to `joinRoom`, send `{"displayName":"Alice"}` as its JSON argument, enable **Ack**, and listen for `playerJoined`. The acknowledgement returns the joining identity on success or a private error on rejection. A blank event name sends `message`, which diagnostics report as `unhandled`.

Keep **Ack** enabled for every command. After joining, send `ready` with `{}`. An eligible lobby player can also send `unready` with `{}`. Use four clients to inspect the deal and separate memorization confirmations. Eligibility, exact responses, recipient privacy, and error mappings belong to [Events Contract](../project-managment/Events%20Contract.md#connection--lobby-events) and [setup events](../project-managment/Events%20Contract.md#setup--deal-events). See the [implementation summary](../IMPLEMENTATION.md) for current implementation capabilities and limitations.

### Connection and fault diagnosis

See the [implementation summary](../IMPLEMENTATION.md) for connection and setup recovery behavior and limitations. Use the diagnostic switches above to inspect event outcomes. Unexpected faults must be logged even when routine diagnostics are disabled; tests inject faults without exposing production debug controls.

## Manual gameplay checks

Use the [local startup instructions](#server-and-client-startup) and compare all four tabs. See [Test Scenarios](../project-managment/Test%20Scenarios.md#manual-scenarios) for the full acceptance criteria.

### Draws and replacements

Allow about four minutes. For repeatable draws, use [development deck ordering](#development-deck-ordering).

1. Restart the server, reload and join four tabs, ready all players to deal, then confirm memorization separately in each tab. Confirm the initially empty discard area cannot be clicked.
2. Have the starter draw from the deck. Only the drawer should see the face. Click a non-power card to discard it. For a powered draw, check that only the drawer sees **Use** and **Don't use**, then choose **Don't use**. On the next turn, click the sole discard top.
3. Confirm every tab sees the held face in the shared area, the discard pile becomes invisible, and movement originates at the discard position. Direct discard is disabled; only the drawer can replace an own-hand card.
4. Replace an occupied own-hand card. Confirm facedown replacement, the displaced discard top, an empty shared area, and exactly one clockwise advancement.
5. Have the next player draw from the deck and discard, creating two discards. On the following turn, draw from discard; confirm the older top appears while the public held card remains available for replacement. Replace it and check the same completion behavior.
6. Confirm other players cannot draw or resolve the held card. On a later deck turn, replace an own-hand card to check that deck resolution still works.

### Jack swaps

Draw a Jack and compare four tabs. Only the owner should see the power offer. Check that own-hand replacement remains available. Click the held card or **Use** and verify everyone sees the Jack before selection starts. Select one card, check that other cards in that hand are disabled, then deselect it. Choose cards in two different hands. The second click should exchange the two backs, discard the Jack, clear outlines and advance once without confirmation. Repeat with both own/opponent and opponent/opponent pairs. Check Skip before and after activation, keyboard selection and reduced motion.

### Peeks and optional swaps

Draw a 7 or 8 to peek at your own card, or a 9 or 10 to peek at an opponent's. Compare all four tabs. Only the drawer should see the offer. Activate the power and check that everyone sees the held card before target selection. Click a legal target once. Only the drawer should see its face. It should remain visible until clicked again, then hide immediately as the turn completes.

For a black queen, select one card. For a black king, select two distinct cards. Click either revealed face to close the peek. Verify the swap starts with no cards selected. Choose any two cards from different hands and check that the second click submits the swap. Try skipping before activation, during selection and after closing the peek. Check keyboard focus and control spacing.

### Active-game recovery

Allow about five additional minutes.

1. Begin play with four tabs using the setup above. Draw a card, then close another player's tab.
2. Confirm survivors return to an unready lobby with empty card areas and their original seats. Join a replacement in the vacant seat, ready all four to deal, and confirm memorization separately.
3. Complete another ordinary turn; confirm the fresh deal is playable without survivor reloads.
4. Separately stop the backend while connected. Confirm affected tabs clear private state and require Reload to rejoin. Restart the backend afterward; unexpected handler faults are covered by automated injection checks.

## Commands and checks

Use focused checks while developing. Broaden checks for changes affecting shared state, socket handling, public types, or other features. Before merging, run both packages' full suites and type checks plus the client production build. Documentation-only edits require reference/requirement review rather than application tests or builds.

### Client commands

Run from `code/client`; scripts are defined in [package.json](client/package.json).

| Command                        | Purpose or selection                                                 |
| ------------------------------ | -------------------------------------------------------------------- |
| `npm.cmd run dev`              | Vite development server                                              |
| `npm.cmd test`                 | Complete client suite                                                |
| `npm.cmd run typecheck`        | Strict JavaScript/JSX and shared public type checks; no output files |
| `npm.cmd run build`            | Production build                                                     |
| `npm.cmd run test:lobby`       | Join form, lobby, readiness, and real-socket lobby-to-deal flow      |
| `npm.cmd run test:setup`       | Memorization, private faces, and departure/redeal behavior           |
| `npm.cmd run test:powers`      | Self-peek client state/actions, private faces, guards, and cleanup   |
| `npm.cmd run test:cards`       | Artwork loading, caching, failure, and retry                         |
| `npm.cmd run test:recovery`    | Connection failure/loss, retry, stale callbacks, cleanup             |
| `npm.cmd run test:fast`        | Unit and fake-socket component tests                                 |
| `npm.cmd run test:integration` | React connected to real Socket.IO servers under jsdom                |

Select a single file, a test name, or a feature in watch mode:

```powershell
npm.cmd exec -- vitest run test/setup/memorization.component.test.jsx
npm.cmd exec -- vitest run test/setup/memorization.component.test.jsx -t "keeps face IDs"
npm.cmd exec -- vitest test/setup/
```

Combine a level and feature, for example `npm.cmd run test:fast -- test/setup/`. [Vite test configuration](client/vite.config.js) discovers unit, component, and integration suffixes recursively under `test/` and excludes shared helpers by discovery pattern. `passWithNoTests: false` rejects empty file selections; the [selection reporter](client/test/helpers/selectionReporter.js) also rejects name filters that skip every test. The default reporter remains enabled. Test failures and empty selections return nonzero exit codes.

### Server commands

Run from `code/server`; scripts are defined in [package.json](server/package.json).

| Command                        | Purpose or selection                                                           |
| ------------------------------ | ------------------------------------------------------------------------------ |
| `npm.cmd start`                | Start the server using the local `.env` file                                   |
| `npm.cmd test`                 | Complete server suite, including assets                                        |
| `npm.cmd run typecheck`        | Strict JavaScript and shared public type checks; no output files               |
| `npm.cmd run test:lobby`       | Joining, display names, seats, and lobby readiness                             |
| `npm.cmd run test:setup`       | Dealing, memorization, and departure/redeal behavior                           |
| `npm.cmd run test:powers`      | All five powers: domain rules and representative four-client socket contracts |
| `npm.cmd run test:cards`       | Deck rules and artwork integrity                                               |
| `npm.cmd run test:recovery`    | Unexpected handler faults and room reset                                       |
| `npm.cmd run test:fast`        | Isolated units; no sockets or asset checks                                     |
| `npm.cmd run test:integration` | Composed server and real-socket tests                                          |
| `npm.cmd run test:assets`      | Public artwork compared with design originals                                  |

Select a single file, a test name, or a feature plus test level:

```powershell
node --test --test-reporter ./test/helpers/reporter.js test/setup/deal.unit.test.js
node --test --test-reporter ./test/helpers/reporter.js --test-name-pattern="recipient views" test/setup/deal.unit.test.js
node --test --test-reporter ./test/helpers/reporter.js "test/setup/**/*.unit.test.js"
```

Keep Node runner options **before file paths**. Use the direct commands for name filtering: appending Node options to an npm test script places them after its file pattern, where the current runtime ignores them. Server scripts use recursive file globs. The [TAP reporter](server/test/helpers/reporter.js) preserves Node output and rejects empty file or name selections that Node otherwise accepts on the current runtime; failures return nonzero exit codes.

### Test organization and fixtures

Keep tests in `test/<feature>/`: client `.unit.test.js`, `.component.test.jsx`, and `.integration.test.js(x)`; server `.unit.test.js`, `.integration.test.js`, and `.asset.test.js`. Put helpers in `test/helpers/`, outside discovery. Group cross-feature scenarios under their primary behavior while retaining representative transitions. Keep current scenario-to-test mappings in the [coverage map](../IMPLEMENTATION.md#automated-coverage). Run server-owned artwork integrity checks with `test:assets`.

The [room harness](server/test/helpers/room.js) creates a fresh server per test, supports injected game state, bounds socket/acknowledgement/event waits, and tears down connections. `activeHarness` creates four real connections with explicit player-room membership and injected active state; use it for isolated turn/power cases. `dealtHarness` exercises real joins and lobby-to-deal transitions. Keep rule combinations in units and socket scenarios focused on handler wiring, recipient privacy, ordered events, and representative recovery. Powers belong in `test/powers/`; their controlled draw/actions build on the shared active fixture.

Use `drain(sender)` after requests before asserting absent or requester-only events: it first acknowledges processing on the initiating connection, then drains every connected recipient. Use the harness `disconnect(client)` to wait for server-side departure handling before draining survivors; a survivor acknowledgment alone does not order another connection's departure. These bounded barriers are installed only by tests. The [socket helpers](server/test/helpers/socket.js) also provide event recording with test-owned listener cleanup. Do not use fixed sleeps to prove the absence of messages. Shared domain fixtures in `activeGame.js` select existing physical cards and acting players and assert immutable rejections. Test expectations must remain independent of production power definitions.

Both type checks use strict TypeScript `checkJs` without emitting files. The [client config](client/tsconfig.json) includes browser JavaScript/JSX and shared public definitions; the [server config](server/tsconfig.json) includes server JavaScript and those shared definitions. Authoritative game-state types remain server-only.

### Pre-merge gate

Run from `code/server`:

```powershell
npm.cmd test
npm.cmd run typecheck
```

Run from `code/client`:

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
```

These non-browser checks do not establish visual correctness. [Test Scenarios](../project-managment/Test%20Scenarios.md) defines intended acceptance scenarios and manual checks. Browser playtesting remains manual; no automated browser suite or test for the reserved `gameState` event is required.

## Documentation ownership and updates

Paths in the first column are repository-relative; links resolve from this file.

| Document                                                                                | Responsibility                                                                           |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [README.md](../README.md) | Project overview, high-level architecture, quick start and navigation |
| [IMPLEMENTATION.md](../IMPLEMENTATION.md) | Delivered capabilities, known limitations, temporary exceptions and representative coverage |
| [GitHub issues](https://github.com/maxshen01/cambio/issues) | Plans, historical decisions, progress and outstanding work |
| [project-managment/MVP.md](../project-managment/MVP.md)                                 | Product goals, audience, scope/exclusions, and release acceptance                                              |
| [project-managment/Game Rules.md](../project-managment/Game%20Rules.md)                 | Gameplay, card visibility policy, powers, matching, scoring, turns, lifecycle                                  |
| [project-managment/Game Data Model.md](../project-managment/Game%20Data%20Model.md)     | State ownership, field meaning, relationships, invariants; keep source JSDoc accurate                          |
| [project-managment/Events Contract.md](../project-managment/Events%20Contract.md)       | Events, payloads, acknowledgements, errors, recipient redaction, ordering; keep shared public types accurate   |
| [project-managment/designs/UI Rules.md](../project-managment/designs/UI%20Rules.md)     | Layout, controls, accessibility, feedback, animations, screen transitions                                      |
| [project-managment/Test Scenarios.md](../project-managment/Test%20Scenarios.md)         | Intended acceptance sequences and manual validation procedures                                                 |
| [code/Development.md](Development.md)                                                   | Setup, commands, dependencies, environment-variable names, diagnostics, verification, documentation ownership                |
| [code/client/README.md](client/README.md) and [code/server/README.md](server/README.md) | Package purpose, minimal startup, entry links                                                                  |

Read the [root README](../README.md) for context and [implementation summary](../IMPLEMENTATION.md) for current behavior and coverage. Inspect relevant source, tests and specifications before making changes.

Update `IMPLEMENTATION.md` in place only for material changes to delivered capabilities, known limitations, temporary exceptions or representative coverage. Remove superseded information. A behavior-preserving refactor normally needs only repairs to invalidated references. Keep implementation histories, internal refactoring details, test-run counts, checkboxes and chronological logs out of status documentation.

Update `README.md` only for changes to the overview, entry instructions, high-level architecture or documentation navigation. Change `project-managment/` only when intended design changes. Implementing an existing requirement does not qualify. MVP changes require deliberate product-scope or acceptance decisions.

Keep affected source comments, JSDoc, and shared public types accurate as part of code changes. Update development and package instructions only when tooling, startup or developer workflows change. Report implementation details, individual check results, unresolved defects and manual validation outcomes in chat or authorized GitHub updates. Do not commit or update GitHub without a separate request. Local coding and test-placement constraints remain in [client instructions](client/AGENTS.md) and [server instructions](server/AGENTS.md).
