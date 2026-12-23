# Server instructions

Place implementation in `src/`: rules/models in `src/game/`, connection code in `src/sockets/`. Use Node's test runner in `test/<feature>/`; helpers belong in `test/helpers/`.

Follow [test organization and fixtures](../Development.md#test-organization-and-fixtures) when adding tests/features; use independent injected-state fixtures, preserve recursive discovery, empty-selection guards, and representative transitions. Use [server checks](../Development.md#server-commands) during development and the [pre-merge gate](../Development.md#pre-merge-gate) for implementation changes. Documentation-only changes need reference/requirement checks.

Use `src/sockets/log.js` for diagnostics; log only event names, outcomes, and small metadata, never incoming payload contents. Unexpected errors must be logged even with diagnostics off. See [diagnostic switches](../Development.md#environment-and-diagnostics) when needed.

Read the [root README](../../README.md) for context and [implementation summary](../../IMPLEMENTATION.md) for current capabilities, limitations and coverage. Inspect relevant code, tests and specifications. Follow the [documentation ownership guide](../Development.md#documentation-ownership-and-updates).

Update `IMPLEMENTATION.md` in place only for material changes to delivered capabilities, known limitations, temporary exceptions or representative coverage. Remove superseded information. A behavior-preserving refactor normally needs only repairs to invalidated references. Keep implementation histories, internal refactoring details, test-run counts, checkboxes and chronological logs out of status documentation.

Update `README.md` only for changes to the overview, entry instructions, high-level architecture or documentation navigation. Change `project-managment/` only when intended design changes. Implementing an existing requirement does not qualify. Keep source comments, JSDoc and shared public types accurate. Update development instructions only when tooling, startup or developer workflows change.

Report implementation details, individual check results, unresolved defects, manual validation outcomes and unverified criteria in chat or authorized GitHub updates. Keep progress checkboxes and chronological logs out of repository documentation. Do not commit or update GitHub without a separate request.

For rule/state changes, inspect Game Rules and Game Data Model; for socket/error/projection changes, Events Contract and shared public types. Also inspect UI Rules if client interactions/presentation change. Find specification paths in the ownership guide.
