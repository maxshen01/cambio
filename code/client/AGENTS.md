# Client instructions

For changes involving game state, events, selectors or player actions, read [game/AGENTS.md](src/game/AGENTS.md).

Place implementation in `src/`: lobby/join components in `src/lobby/`, socket setup in `src/socket/`. Use React Testing Library/Vitest in `test/<feature>/`; helpers belong in `test/helpers/`.

Follow [test organization and fixtures](../Development.md#test-organization-and-fixtures) when adding tests/features; preserve empty-selection guards and representative transitions. Use [client checks](../Development.md#client-commands) during development and the [pre-merge gate](../Development.md#pre-merge-gate) for implementation changes. Documentation-only changes need reference/requirement checks. Leave browser and visual validation to the user.

Use `src/socket/log.js` for diagnostics; log only event names, outcomes, and small metadata, never display names or full payloads. See [diagnostic switches](../Development.md#environment-and-diagnostics) when needed.

Read the [root README](../../README.md) for context and [implementation summary](../../IMPLEMENTATION.md) for current capabilities, limitations and coverage. Inspect relevant code, tests and specifications. Follow the [documentation ownership guide](../Development.md#documentation-ownership-and-updates).

Update `IMPLEMENTATION.md` in place only for material changes to delivered capabilities, known limitations, temporary exceptions or representative coverage. Remove superseded information. A behavior-preserving refactor normally needs only repairs to invalidated references. Keep implementation histories, internal refactoring details, test-run counts, checkboxes and chronological logs out of status documentation.

Update `README.md` only for changes to the overview, entry instructions, high-level architecture or documentation navigation. Change `project-managment/` only when intended design changes. Implementing an existing requirement does not qualify. Keep source comments, JSDoc and shared public types accurate. Update development instructions only when tooling, startup or developer workflows change.

Report implementation details, individual check results, unresolved defects, manual validation outcomes and unverified criteria in chat or authorized GitHub updates. Keep progress checkboxes and chronological logs out of repository documentation. Do not commit or update GitHub without a separate request.

For UI changes, inspect UI Rules; for socket changes, Events Contract and shared public types; for eligibility/privacy, Game Rules. Find specification paths in the ownership guide.
