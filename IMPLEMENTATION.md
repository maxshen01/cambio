# Cambio implementation

This page describes what four players can do today. The [Game Rules](project-managment/Game%20Rules.md) and [Events Contract](project-managment/Events%20Contract.md) cover the full intended game.

## Waiting for players and setup

The [development server](code/Development.md#development-bots) can seat up to three bots. Each joins through Socket.IO, readies for the deal and confirms memorization. Each bot [remembers cards](code/server/src/bots/memory.js) independently using only its own view. It has a 90% chance of remembering a newly seen hand card and tracks that knowledge through swaps and gifts.

Bots take ordinary turns with a 1.5–3 second delay per decision. They take a discard worth at most four points if it improves their estimated hand, valuing unknown cards at six. They replace the highest estimated card when beneficial and otherwise discard deck draws or skip powers. They wait for gifts and penalties to settle before reassessing their hand. Bots do not yet attempt matches, give cards, activate powers or call Cambio.

Players join one room with unique, normalized display names. They can ready or unready before the room fills. Four connected, ready players trigger a deal from two shuffled decks including jokers. Each player receives four cards and sees only their own bottom two faces.

Ready marks reset for memorization. The client echoes the current deal number when confirming. Repeated or older deals cannot reopen hidden cards, and a request for a rematch cannot count as a memorization confirmation. Each accepted confirmation hides that player's opening faces. A rejected confirmation leaves them visible. The fourth confirmation starts clockwise play from a random seat. The [server](code/server/src/game/setup.js) tracks the waiting table, memorization and active play as separate phases.

## Ordinary turns and discard handling

The current player draws once. A held card sits outside the hand until the player resolves it.

- **Deck** — Only the drawer sees the face. They can replace an occupied card in their own hand, discard a card without a power or resolve a power below.
- **Discard pile** — Everyone sees the draw and any older top it exposes. The drawer must replace an occupied card in their own hand. With an empty hand, the card goes facedown into slot 1 and the turn ends without a new discard.

[Replacement](code/server/src/game/turns/actions.js) puts the draw facedown and discards the displaced card. Neither card activates a power. Completed turns advance one seat clockwise. With at most two deck cards and at least three discards, [refill](code/server/src/game/deck.js) shuffles older discards under the remaining deck, keeping the top two discards in place.

## Powers

The drawer receives the private power offer with the deck draw in a single `cardDrawn` event. Only powered deck draws offer **Use** and **Don't use**. Replacement remains available until activation. A single `powerActivated` event reveals the held card publicly and enables target selection for the drawer. The server rejects direct powered discards with `POWER_CHOICE_REQUIRED` and preserves the offer. The last required click submits the selection. Completing or skipping the power discards the held card and ends the turn.

| Card | Effect |
| --- | --- |
| 7 or 8 | Peek at one of your cards. |
| 9 or 10 | Peek at one opponent's card. |
| Jack | Swap two facedown cards belonging to different players. |
| Black queen or king | Peek at one or two distinct cards respectively, in any hands. Then choose a fresh Jack-style swap or skip it. |

Only the user sees peeked faces. Other players see outlined backs. Clicking a revealed card closes the entire peek without a timer. For a queen or king, swap selection and Skip wait for the server to confirm peek completion. A rejection restores the peek. Success erases the retained faces and starts a fresh selection. See [power rules](code/server/src/game/turns/powers.js) and [client transitions](code/client/src/game/powerTransitions.js).

## Matching, gifts and penalties

Each player gets one accepted attempt per new turn discard, even when successive discards look identical. Anyone without a held draw may attempt a match unless a power is resolving. An exposed older discard consumes an attempt without a penalty or win. Otherwise, the first printed-rank match moves the flipped card onto the pile. Later correct flips have no effect. Wrong guesses give the matcher a facedown penalty. [Match results](code/server/src/game/matching.js) preserve the turn and any held draw.

Matching an opponent's card requires giving them one of your hand cards followed by a penalty. With an empty hand, only the penalty applies. [Gift settlement](code/server/src/game/matchSettlement.js) pauses drawing and card resolution while other players may still match. Gift and penalty faces stay hidden. Additions fill the lowest vacancy first. The eighth card triggers a private warning. Overflow disconnects the affected player, and an unavailable mandatory penalty aborts the game.

The board briefly shows the flip and identifies the matcher. [Advice](code/client/src/advice/adviceDefinitions.js) prioritizes mandatory gifts over power instructions and errors over warnings and local match feedback. The board supports keyboard selection, reduced motion and artwork retries.

## Calling Cambio, final turns and matching

The current player can **Call Cambio** once per round before drawing, while holding a card, during a power or while choosing their own mandatory gift. Another player's pending gift blocks the call. All four boards announce the caller by name. Calling preserves the turn, private peeks, selected targets and match allowances. The giver still has to give a card and the recipient gets the automatic penalty before drawing resumes.

The caller can finish a pending swap involving their own cards. Each other player then takes [one final turn clockwise](code/server/src/game/turns/lifecycle.js). During these turns, Jack swaps and black queen or king swaps cannot target the caller’s hand. Other players can still peek at and match the caller’s cards. The caller can still match and give cards.

When play would return to the caller, the server clears the turn, sets the [configured deadline](code/Development.md#final-matching-window) (one second by default) and sends `finalMatchGraceStarted` instead of another turn notice. All boards remove the turn indicator and keep hands concealed.

All four boards show the duration and a shrinking bar in the [advice panel](code/client/src/advice/AdvicePanel.jsx). Players with an unused attempt and a discard can match, including while someone else owes a gift. Starting grace preserves existing attempts. The [client timer](code/client/src/game/gameEventHandlers.js) stops new attempts locally. The server accepts [matches](code/server/src/game/matching.js) strictly before its own deadline, so a last-moment click can arrive too late.

Boards still process delayed results and allow required gifts after expiry. The panel can briefly show **Final matching complete** while waiting for the server result. Only `roundOver` reveals the hands.

## Scoring and results

At the final matching deadline, the [server timer](code/server/src/sockets/roundCompletion.js) finishes the game automatically. If a gift is outstanding, completion waits until the server publishes both the gift and its automatic penalty. An abort cancels the timer.

The [server scoring engine](code/server/src/game/scoring.js) calculates totals from the cards remaining in each hand. The lowest total wins, with fewer cards breaking a tie. Players still tied share victory in seat order. Calling Cambio has no effect on the score.

The server [saves a frozen result](code/server/src/game/roundCompletion.js) separate from live player records, clears gameplay and readiness, and rejects further play. Only the four participants receive `roundOver` with all hands face up, the caller, scores, card counts and winners, followed by `gameOver` with the same winner IDs.

On `roundOver`, the [client](code/client/src/game/gameTransitions.js) replaces temporary flips with the server's final hands and removes gameplay controls, piles and advice. Once the artwork is ready, all occupied slots [flip together](code/client/src/cards/useFinalReveal.js) over 600 ms, followed by a 500 ms pause. Reduced motion skips both. Cards stay face up in their original positions, including gaps left by removed cards.

After the reveal, a persistent green [scoreboard](code/client/src/board/Scoreboard.jsx) announces the winners and shows each winning hand separately. Empty hands are labelled. The standings show all four players, card counts and scores, mark the local player and identify who called Cambio. Equal scores and card counts share a place in seat order. The centre of the board expands to keep the hands around it visible. If artwork fails, card names appear in its place and players can retry without replaying the reveal.

## Playing again

After the reveal, **Ready Up** and a count appear below the standings. Ticks and crosses beside the seats show current readiness. Players can **Unready** until four connected players are ready. The standings and revealed hands stay in place until each player receives their private `dealComplete` event.

A new deal keeps the same connections, names, seats and grace duration. Scores and all other game data reset. Everyone confirms memorization again before the server randomly chooses the first turn.

If someone leaves after scoring, [the server](code/server/src/game/lobby.js) frees their seat and keeps everyone else's readiness. Original players still see the departed player's name, final hand and standing. The board marks them disconnected and shows any new occupant's readiness separately. A replacement joins unready and sees only the waiting table with the same live count. When the last occupant leaves, the server clears the result and opens an empty table.

## Recovery and connection handling

The [client](code/client/src/game/gameRequests.js) waits for a private acknowledgement for every command, including joining and readiness. The board continues to receive events while controls are locked. After ten seconds without an outcome, the client disconnects and offers reload to rejoin. It never retries automatically. A seated timeout during play triggers the usual departure and abort.

- A departure during memorization cancels the deal. During active play, a seated departure or unexpected handler fault [aborts the game](code/server/src/game/recovery.js). Survivors keep their seats, clear private cards and readiness, and can start again once four seats are filled.
- Unexpected lobby or setup faults reset the room and disconnect everyone. Ordinary validation errors go only to the requester.
- Initial connection failure allows retry with the entered name. Losing an established connection clears local game state and requires a reload to rejoin.

## Known limitations and unimplemented features

- There is no persistence, automatic reconnection, session resume or snapshot synchronization.

## Automated coverage

Representative checks for [Test Scenarios](project-managment/Test%20Scenarios.md) are listed below. Connected gameplay tests run four copies of the React app in jsdom through real Socket.IO joins, readiness, dealing and memorization. [Controlled deck ordering](code/client/test/helpers/connectedGame.jsx) makes draws repeatable. Focused server socket tests can still start from injected game state. See [manual gameplay checks](code/Development.md#manual-gameplay-checks) for browser layout, motion and interactions.

| Scenario | Representative tests |
| --- | --- |
| IT-01 — Join through first turn | [Four clients](code/client/test/lobby/lobby.integration.test.jsx), [private deal and confirmation validation](code/server/test/setup/setup.integration.test.js) |
| Development bots | [Seat count settings](code/server/test/bots/config.unit.test.js), [automatic readiness, memorization and recovery after departures](code/server/test/bots/participation.integration.test.js) |
| Bot memory | [Recall and card movement](code/server/test/bots/memory.unit.test.js), [two bots observing private peeks, public flips, gifts and resets](code/server/test/bots/memory.integration.test.js) |
| Bot turns | [Draw source](code/server/test/bots/draw.unit.test.js), [replacement decisions](code/server/test/bots/replace.unit.test.js), [consecutive turns, gift interruptions and aborts](code/server/test/bots/turns.integration.test.js) |
| IT-02, IT-03, IT-03a — Draws and replacements | [Connected turns](code/client/test/turns/deckTurns.integration.test.jsx), [discard pickup and refill](code/server/test/turns/discardTurns.unit.test.js), [four self-matches and empty-hand pickup](code/client/test/matching/matchTurns.integration.test.jsx) |
| IT-04, IT-05 and Jack — Powers | [Draw and activation](code/server/test/powers/powerOffer.integration.test.js), [private peeks](code/client/test/powers/opponentPeek.integration.test.jsx), [blind swaps](code/client/test/powers/blindSwap.integration.test.jsx), [queen and king sockets](code/server/test/powers/peekSwap.integration.test.js), [queen and king peeks, delayed acknowledgements and fresh swaps](code/client/test/powers/peekSwap.integration.test.jsx) |
| IT-06 through IT-09 — Matching and settlement | [Socket outcomes](code/server/test/matching/matching.integration.test.js), [gifts and penalties](code/server/test/matching/matchSettlement.unit.test.js), [immediate and delayed wins through gift settlement](code/client/test/matching/delayedResult.integration.test.jsx), [competing matches and rejection recovery](code/client/test/matching/matchTurns.integration.test.jsx) |
| IT-10 — Declaration | [Eligibility](code/server/test/turns/callCambio.unit.test.js), [gift settlement](code/server/test/matching/matchSettlement.unit.test.js), [socket visibility](code/server/test/turns/callCambio.integration.test.js), [command recovery](code/client/test/turns/callCambio.component.test.jsx), [four boards during a swap or gift](code/client/test/turns/callCambio.integration.test.jsx) |
| IT-10 — Final turns | [All caller seats and turn endings](code/server/test/turns/finalRound.unit.test.js), [discard pickup event order](code/server/test/turns/finalRound.integration.test.js) |
| IT-10, IT-11 — Final matching on the board | [Four boards through expiry, late gifts and results delivery](code/client/test/turns/finalRound.integration.test.jsx), [allowances and timer cleanup](code/client/test/matching/matchingActions.component.test.jsx), [countdown and delayed settlement](code/client/test/matching/matchingUi.component.test.jsx) |
| Final-turn caller protection | [Swap validation](code/server/test/powers/callerProtection.unit.test.js), [private rejections](code/server/test/powers/callerProtection.integration.test.js), [four boards with swaps and peeks](code/client/test/powers/callerProtection.integration.test.jsx) |
| IT-10, IT-11 — Server final matching | [Deadline and settlement](code/server/test/matching/matchSettlement.unit.test.js), [private late rejections and late gifts](code/server/test/matching/finalGrace.integration.test.js), [overflow, missing penalties and redeal](code/server/test/matching/matchingRecovery.integration.test.js) |
| IT-10, IT-11 — Scoring rules | [Card values, hand totals, tie-breaks and joint winners](code/server/test/scoring/scoring.unit.test.js) |
| IT-10, IT-11 — Automatic completion | [Deadline, gift ordering, participant-only results, stale callbacks and fault recovery](code/server/test/scoring/roundCompletion.integration.test.js) |
| IT-10, IT-11 — Final hands | [Four boards with identical final faces](code/client/test/turns/finalRound.integration.test.jsx), [timing, reduced motion, late events and cleanup](code/client/test/turns/finalReveal.component.test.jsx) |
| IT-10, IT-11 — Scoreboard | [Rankings, joint winners, empty hands and persistent results](code/client/test/turns/finalReveal.component.test.jsx), [artwork failure and retry](code/client/test/cards/artworkLoading.component.test.jsx) |
| Rematches | [Reversible readiness and reset](code/server/test/setup/rematchReady.unit.test.js), [winner departure and empty room](code/server/test/scoring/roundCompletion.integration.test.js), [joint winners, successive deals, stale confirmations and replacement from the waiting table](code/client/test/turns/rematch.integration.test.jsx) |
| IT-12 — Abort and recovery | [Replacement and redeal](code/client/test/recovery/activeRecovery.integration.test.jsx), [server faults](code/server/test/recovery/), [connection loss](code/client/test/recovery/connection.integration.test.jsx), [command timeouts and stale replies](code/client/test/recovery/commandAck.component.test.jsx) |
| Board and artwork | [Advice](code/client/test/advice/advice.component.test.jsx), [artwork loading](code/client/test/cards/artworkLoading.component.test.jsx), [card assets](code/server/test/cards/artwork.asset.test.js) |

The [development deck ordering helper](code/Development.md#development-deck-ordering) has no automated coverage.
