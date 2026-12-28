---
name: implement-plan
description: Implement an approved repository plan for frontend, backend, cross-stack, or documentation work. Use when the plan is supplied or already approved; do not use to draft a plan.
---

# Implement an approved plan

Never launch, attach to, inspect, or control a browser, or check browser availability, during this workflow. This includes browser automation, headless browser tests, screenshots, and visual verification. Do not invoke browser or computer-use tools to perform these actions.

Use repository inspection, non-browser tests (including DOM tests using jsdom), typechecks, builds, and API/Socket.IO checks as appropriate. Leave manual browser and visual testing to the user. Report browser-dependent checks as unrun and visual acceptance criteria as unverified until the user validates them; do not claim automated checks establish visual correctness. If a required check launches a browser, skip that check, explain why, and continue with applicable non-browser checks.

Read the root README for project context and `IMPLEMENTATION.md` for the current delivered capabilities, limitations and coverage. Inspect relevant source, tests and specifications before implementing changes.

Update `IMPLEMENTATION.md` only when the delivered capability, known limitation, temporary implementation exception or representative coverage materially changes. Revise the existing description in place. Remove superseded information.

Do not append implementation histories, step-by-step change summaries, internal refactoring details, test-run counts, progress checkboxes or chronological logs. A behaviour-preserving refactor normally requires no implementation-status update unless it invalidates existing references.

Update `README.md` only when the project overview, entry instructions, high-level architecture or documentation navigation changes.

Update `project-managment/` only when the intended design changes. Implementing an existing requirement does not qualify. Keep affected source comments and public types accurate. Update development instructions only when tooling, startup or developer workflows change.

Report implementation details, individual check results, unresolved defects and manual validation outcomes in chat or authorised GitHub updates.

## Coding standards

Apply these rules when writing code and review the changes against them before finishing.

- Functions should have a single, clearly identifiable responsibility.
- Prefer named helper functions over deeply nested functions.
- Avoid nested ternaries and complicated inline conditions.
- Use descriptive variable names, particularly for booleans.
- Group related functions by responsibility.
- Separate orchestration, business logic and state management.
- Prefer explicit, readable code over clever abstractions.
- Avoid unnecessary abstractions and premature optimization.
- Preserve existing architectural patterns unless there is a clear justification for changing them.

## Implementation workflow

1. Read the approved plan, relevant repository instructions, and affected code. Turn the intended behavior and acceptance criteria into a short implementation checklist.
2. Implement in small steps. For meaningful behavior changes or regressions, first write a test that fails for the intended reason, then make it pass. Use judgment for documentation, styling, and other low-risk edits. Test observable behavior rather than implementation details.
3. Give new or substantially changed source files a concise purpose comment. Add useful comments above exported or non-obvious functions; skip comments that only repeat the code.
4. For event-driven flows, add minimal, configurable logging when it helps diagnosis. Record outcomes and small useful metadata without sensitive data, full payloads, or routine noise. Follow the project's logger and configuration conventions.
5. If the plan conflicts with repository reality or misses a necessary step, make the smallest change that fulfills its intent and explain the deviation. Ask only when the choice would materially change the intended result.
6. During development, run only the focused tests necessary to verify the changed code and directly affected behavior or interfaces. Select specific test files, test names, or feature suites; do not run the complete test suite or the full pre-merge gate. Broaden focused coverage only when a change or failure shows that another area is affected. Run typechecks or builds only when needed to validate the change. Full-suite checks belong to the separate pre-merge stage, not routine implementation completion. For documentation-only edits, check references and requirements instead of running application tests or builds.
7. Report what changed, which focused checks passed, failed, or were not run, any plan deviation, and each acceptance criterion left unverified. State that full-suite verification is deferred to pre-merge; do not claim it passed. Give the user practical browser-testing instructions when visual validation is needed.
