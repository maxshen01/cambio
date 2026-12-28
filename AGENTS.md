# Cambio repository guide

## Repository navigation

Use this map to find the sections, source files and tests relevant to the task. You do not need to read every document by default.

| Document | Consult for |
| --- | --- |
| [README.md](README.md) | Project overview, architecture and quick start |
| [IMPLEMENTATION.md](IMPLEMENTATION.md) | Current capabilities, limitations, temporary exceptions and automated coverage |
| [code/Architecture.md](code/Architecture.md) | Component responsibilities, source locations and how player actions flow through React, Socket.IO and the server back to the UI |
| [code/Development.md](code/Development.md) | Setup, commands, diagnostics, verification and documentation ownership |
| [project-managment/MVP.md](project-managment/MVP.md) | Product scope and acceptance requirements |
| [project-managment/Game Rules.md](project-managment/Game%20Rules.md) | Gameplay rules, eligibility, powers and scoring |
| [project-managment/Game Data Model.md](project-managment/Game%20Data%20Model.md) | Server state, field meanings and invariants |
| [project-managment/Events Contract.md](project-managment/Events%20Contract.md) | Socket events, payloads, acknowledgements, errors, visibility and ordering |
| [project-managment/designs/UI Rules.md](project-managment/designs/UI%20Rules.md) | Layout, interactions, card visibility and accessibility |
| [project-managment/Test Scenarios.md](project-managment/Test%20Scenarios.md) | Expected behavior and acceptance scenarios |
| [code/shared/protocol.js](code/shared/protocol.js) | Implemented public event types and payloads |
| [code/client/AGENTS.md](code/client/AGENTS.md) | Client-specific development instructions |
| [code/server/AGENTS.md](code/server/AGENTS.md) | Server-specific development instructions |

## Understanding the implementation

Specifications describe intended behavior. `IMPLEMENTATION.md` summarizes delivered behavior. Check the relevant source and tests to establish actual behavior, and flag any discrepancies.
