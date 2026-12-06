# 09 - Implementation Plan

How the whole game gets built, session by session, and which sessions need the stronger orchestrator.

**First release:** hot-seat on one laptop. Players take turns to set up (with a hand-over screen between them), then watch the battle together as a replay. Two-device networked play is deferred to a later session (see the end of this doc).

## Model policy
- **Orchestrator (director):** one per session. **Opus** by default. **Fable** for the sessions marked as hard below, where most of the work is design under tight constraints (determinism, interacting rules, protocol correctness) rather than volume of code.
- **Sub-agents:** always **Sonnet** or lower. Never Opus or Fable.
  - **Sonnet:** any task that writes logic, tests or rendering code.
  - **Haiku:** mechanical work only: transcribing doc tables into `src/data/`, config boilerplate, running the screenshot script and reporting, renaming, doc index updates.
- The director's model is chosen when the session starts. It cannot change mid-session, so a hard milestone gets its own session.
- The director role and rules are unchanged from `08-build-workflow.md`: interfaces first, one task per file set, verify every diff, commit after each verified task.

## Difficulty ranking
Ranked from hardest. "Why" is what makes it hard for an agent, not just how much code it is.

| Rank | Element | Milestone | Why it is hard | Director |
|---|---|---|---|---|
| 1 | **Deterministic combat sim core** | M1a | Integer maths, stable ordering, state hashing and an event stream that every later milestone depends on. Mistakes show up as replays that do not match their result, and later as two devices disagreeing. The interfaces must also leave room for upgrades (M4) so the sim is not rewritten later. | **Fable** |
| 2 | **Combat rules** (projectiles, landing markers, evade, stances, targeting, taunt, shield, heal, splash, armour, vision, pending XP) | M1b | Many rules interact in one tick loop; order of resolution decides outcomes. Must reproduce the worked balance checks in `02-gameplay.md` (lone Zippy loses to lone Boomer, etc.). | **Fable** |
| 3 | **Upgrade abilities that add new sim mechanics** (Cluster Shot, Delayed Fuse, Homing, Earthquake, Afterimage, Barrage, Reactive Armour, mutual-exclusion guard rails) | M4a | Each one changes projectile or damage behaviour inside the deterministic loop. Low risk if M1a built the hooks well, high risk if not. | **Fable** |
| 4 | Terrain generator with constraints (neighbour diff, connectivity, 2-wide corridor, fairness re-rolls) | M0 | A real algorithm, but self-contained and easy to test exhaustively over 1000 seeds. | Opus |
| 5 | Battle replay renderer (interpolating sim events, arcs, markers, health bars, VFX, play/pause, 1x/2x, restart, skip) | M1c | Large but well-specified once the event stream exists. Performance on integrated laptop graphics needs measuring, not cleverness. | Opus |
| 6 | Hot-seat match loop: phase state machine, hand-over screens, economy, garage, Wrecked, setup UI | M2 | Many rules but each is simple and data-driven; good unit-test coverage is straightforward. | Opus |
| 7 | Camera with two modes (arc-clamped setup, free replay) and mouse/keyboard input | M0 | Small scope now that touch is out. | Opus |
| 8 | Progression UI and economy (XP thresholds, offers, buying, card UI) | M4b | Rules and UI on top of existing systems. | Opus |
| 9 | Art, audio, results screens, GitHub Pages deploy | M5 | Volume work. | Opus |
| (later) | Networking: QR pairing, protocol, commit-reveal, desync and reconnect | M3 | No signalling server, SDP must fit a QR code, phase-validated protocol, recovery paths, real-device testing. | **Fable** |

## Sessions
Each session starts from `main` (cloud sessions clone the default branch), works on its own `claude/<topic>` branch, and ends with the branch merged to `main` once Aidan approves. Do not start the next session until the previous milestone is on `main`.

| Session | Milestone | Director | Sub-agents | Depends on |
|---|---|---|---|---|
| S1 | M0 Board, terrain, camera, placeholder units (+ determinism spike) | Opus | Sonnet, Haiku for scaffold config | design docs on `main` |
| S2 | M1a Sim core | **Fable** | Sonnet | S1 |
| S3 | M1b Combat rules | **Fable** | Sonnet | S2 |
| S4 | M1c Battle replay renderer | Opus | Sonnet | S3 |
| S5 | M2 Hot-seat match loop (**first playable**) | Opus | Sonnet, Haiku for data | S4 |
| S6 | M4a Upgrade mechanics in the sim | **Fable** | Sonnet | S3 (can run before or after S5) |
| S7 | M4b Progression loop and UI | Opus | Sonnet, Haiku for data | S5, S6 |
| S8 | M5 Polish and deploy (**first release**) | Opus | Sonnet, Haiku | all |
| S9 (later) | M3 Two-device networked mode | **Fable** | Sonnet | S8 |

S2 and S3 can be one Fable session if it stays manageable; they are split so each has a clear finish line and the session does not run out of context mid-design.

### S1 - M0 (Opus)
Tasks T1-T6 exactly as in `08-build-workflow.md`, plus one throwaway spike in `spikes/` (not shipped):
- **T7 Determinism spike (Sonnet):** run a small integer-only simulation loop (PRNG, integer sqrt, sorted iteration) in Node and in Playwright Chromium, compare hashes. Confirms the test harness S2 will reuse.

### S2 - M1a Sim core (Fable)
Director designs and writes before any sub-agent starts:
- `src/sim/fixed.ts` conventions (see Decision D2 below), `src/sim/types.ts` for `SimInput`, `SimState`, `UnitState`, `Projectile`, `SimEvent`.
- `simulate(input: SimInput): SimResult` and `step(state: SimState): SimEvent[]`, `hashState(state): number`. The replay renders the event list from `simulate`, so the result is known before playback starts.
- An **effects/modifier hook layer** (stat modifiers, on-fire, on-hit, on-land, on-damage-taken, periodic) so M4a upgrades plug in without editing the core loop.

Sonnet tasks (parallel where files differ): fixed-point helpers and integer sqrt; A* on the height grid with slope cost and unit blocking; line of sight and shared team vision (used for targeting only, not drawn); unit data transcription into `src/data/units.ts` (Haiku acceptable); state hashing; determinism test harness (Node + Chromium, golden hashes).

Done when: two scripted squads walk toward each other and stop at range; replay gives identical hashes in Node and Chromium; no floats in sim state.

### S3 - M1b Combat rules (Fable)
Director fixes the **order of resolution inside one tick** in a doc comment and test before sub-agents start (e.g. vision, targeting, movement and evade, firing, projectile landing, damage, deaths, XP banking, end check).

Sonnet tasks: weapons and cooldowns with min range and high-ground range; projectiles with flight time, scatter and Lead prediction; landing markers as events; evade rule by stance; targeting preferences and Bruno taunt; Shelly shield and Patch heal; splash falloff and armour; pending kill XP; 90 s cap and HP tiebreak.

Done when: scenario tests reproduce the worked checks in `02-gameplay.md`; a 12 v 12 battle is deterministic over 100 seeds; battles end in the 30-60 s target range with the placeholder roster (or the gap is reported).

### S4 - M1c Battle replay (Opus)
Renderer consumes `SimEvent[]` only. Camera in replay mode (neutral side-on start, free orbit, reset key). No fog of war drawn. Tasks: unit movement interpolation and facing; projectile arcs and landing markers; hit flash, damage numbers, death puff; health bars; play/pause, 1x/2x, restart, skip with keyboard shortcuts; frame-rate check at 1366 x 768 and 1920 x 1080 with 24 units.

### S5 - M2 Hot-seat match loop (Opus)
`src/game/` phase state machine (Title, Setup first player, Hand-over, Setup second player, Battle replay, Results, Upgrade, Match end), setup order alternating each round, economy (supply, deployment cap, upkeep, repair fee, income), garage (20 / 12), Wrecked state, placement UI for mouse and keyboard (tray, drag or click-to-place, stance picker, shortcuts), hand-over cover screen, results screen with "watch again", match end, `localStorage` save after each phase. Economy numbers in `src/data/economy.ts`.

Done when: two people can play a full match on one laptop from title to match end.

### S6 - M4a Upgrade mechanics (Fable)
Implement every upgrade from `04-progression.md` through the hook layer, with a test per upgrade and tests for the mutual-exclusion guard rails. Upgrade definitions in `src/data/upgrades.ts`.

### S7 - M4b Progression loop (Opus)
XP thresholds and level-ups at round end, offer of 3 cards per level-up chosen during each player's own setup turn, buying and saving offers, upkeep scaling, card UI, unit names and titles.

### S8 - M5 Polish (Opus)
Sprite art pass, Wrecked visuals, audio with click-to-enable, results and match-end screens, colour-blind base markers, GitHub Pages workflow, tuning pass.

### S9 - M3 Two-device mode (Fable, after the first release)
As in `05-networking.md`: SDP codec and QR pairing, peer connection, phase-validated protocol, commit-reveal, hash exchange and desync fallback, reconnect. Starts with a QR/SDP size spike. Requires real-device testing by Aidan.

## Decisions needed before the sessions that use them
From `07-open-questions.md`. Recommended answers in brackets; Aidan to confirm.

| # | Decision | Needed by | Recommendation |
|---|---|---|---|
| D1 | Board 12 x 16, one unit per tile (19, 20) | S1 | Keep both for MVP |
| D2 | Determinism approach (27) | **S2** | **Integers only in sim state.** Positions as tile coordinates plus integer sub-tile progress (e.g. 1/1000 tile), HP and damage as integers, percentages as integer basis points, distances on the grid without `Math.sqrt` (or with an integer sqrt). No floats in anything that is hashed. |
| D3 | Prototype art (24) | S1 | Procedural layered placeholders until S8 |
| D4 | Battle cap (21) | S3 | Keep 90 s |
| D5 | Economy structure (12, 14, 15) | S5 | Loss at "below cheapest deployable unit"; offers can be saved; garage full means discard with no refund |
| D6 | Terrain midline (17) and halves (18) | S1 | Decorative river on the midline; same size and height range per half |
| D8 | Placement controls (23) | S5 | Click-select then click-tile, drag as an extra; keyboard shortcuts for Ready, stance cycle, undo |
| D9 | Hosting (28), reload survival (29) | S5 | GitHub Pages; survive reload via `localStorage` save after each phase |

Settled: hot-seat first (D7 hidden placement is the hand-over screen), laptop first, setup camera locked to the active player's arc, replay camera neutral and free, no fog of war in the replay.

## Kickoff prompts
Paste into a new session with the named model selected.

**S1 (Opus):**
> Read CLAUDE.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then run session S1 (Milestone M0 plus spike T7). You are the director. Sub-agents run on Sonnet (Haiku for mechanical tasks only). Verify each result, commit and push to a `claude/` branch, and report the spike result.

**S2, S3, S6, S9 (Fable):**
> Read CLAUDE.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then run session S<n>. You are the director on Fable. Design and write the interfaces and the tick-order or protocol rules yourself before spawning anything. Sub-agents run on Sonnet (Haiku for mechanical tasks only), never Opus or Fable. Verify every diff, run the determinism tests, commit and push to a `claude/` branch.

**S4, S5, S7, S8 (Opus):**
> Read CLAUDE.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then run session S<n>. You are the director on Opus. Sub-agents run on Sonnet (Haiku for mechanical tasks only). Verify each result, commit and push to a `claude/` branch.
