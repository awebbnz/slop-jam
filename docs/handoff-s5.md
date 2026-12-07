# Handoff: session S5 (M2 hot-seat match loop, first playable)

> **Done (2026-12-07).** S5 was built from this handoff; see `09-implementation-plan.md` "What S5 added". Kept for reference.

Written at the end of S4 (2026-12-06). S1-S4 are merged to `main` (S4 in awebbnz/slop-jam#4). This doc is the starting point for S5; the design docs stay the source of truth.

## Kickoff
Director on **Opus**. Paste into a new session:
> Read CLAUDE.md, docs/08-build-workflow.md, docs/09-implementation-plan.md and docs/handoff-s5.md, then run session S5. You are the director on Opus. Sub-agents run on Sonnet (Haiku for mechanical tasks only). Verify each result, commit and push to a `claude/` branch.

Read all of `docs/00`-`09` first (CLAUDE.md requires it). For S5 the key sections are `03-game-flow.md` (the whole loop), `02-gameplay.md` "Economy", "Match structure", "Fallen units return as Wrecked" and "Board and placement", `04-progression.md` "XP" (banking, Wrecked halving), and `01-visual-design.md` "UI".

## Goal and finish line
Two people can play a full match on one laptop from title to match end: Title, Setup (first player), Hand-over, Setup (second player), Battle replay, Results, (Upgrade placeholder), repeat, Match end. Setup order alternates each round. Saved to `localStorage` after each phase so a reload resumes. Economy numbers in `src/data/economy.ts`. Level-up offers, upgrade cards and buying are **S7**, not S5; S5 only needs to carry XP and levels in the unit record and show a placeholder upgrade step (or skip it).

## Decisions to confirm with Aidan before building
These are recommendations in `09-implementation-plan.md`, not yet confirmed. Ask at the start of the session and record the answers in `07-open-questions.md` (Decided) and the relevant doc.

| # | Question | Recommendation |
|---|---|---|
| D5 | Loss trigger (07 #12) | Lose at the start of your setup if supply is below the cheapest deployment cost you have |
| D5 | Garage full at 20 (07 #15) | Discard to make room, no refund |
| D5 | Offers saved (07 #14) | Yes, until the next level-up (affects S7 more than S5) |
| D8 | Placement controls (07 #23) | Click a tray card or garage unit, then click a tile; drag as an extra. Keys for Ready, stance cycle, undo |
| D9 | Hosting and reload (07 #28, #29) | GitHub Pages (deploy in S8); survive reload via `localStorage` after each phase |
| new | Starting roster | Not specified in the docs. Does the garage start empty, with every unit recruited from the tray at base cost when first fielded (`02-gameplay.md` Garage), or with a starter squad? |
| new | Setup timer | `03-game-flow.md` says 60-90 s with auto-Ready. Keep a timer in hot-seat, make it optional, or leave it out for the first playable? |
| new | Results "MVP unit" | Which rule picks it (most kills, then most damage?) |

Two combat findings from S3 are still open (`07-open-questions.md`, combat model 3 and 4): artillery loses to a Balanced Bruno 1 v 1, and battle length is short with random placements (median about 30 s). S5 is the first time real placements exist; note what battles feel like but do not retune the sim in S5 unless Aidan asks.

## What exists that S5 builds on
**Sim (do not change rules without updating `02-gameplay.md` and the golden hashes):**
- `simulate(input: SimInput): SimResult` in `src/sim/sim.ts`. `SimInput = { map, roundSeed, units: UnitSetup[], maxTicks? }`; `UnitSetup = { id, side, kind, x, y, stance, effects }` where (x, y) is the 2x2 block origin and `effects` is an ordered list of `{ id, stacks }` (Wrecked is `{ id: 'wrecked', stacks: 1 }`, defined in `src/data/effects.ts`). Ids must be unique positive integers; units act in id order.
- `SimResult.outcomes`: per unit `{ id, side, alive, hp, kills, xp }`, where `xp` is XP banked this battle. `winner` is `'A' | 'B' | 'draw'`, `endReason` is `'eliminated' | 'timeout'`.
- `generateTerrain(seed)` in `src/sim/terrain.ts`: same board every round of a match. Side A owns rows 0-11, side B rows 12-23. A unit's whole 2x2 block must be inside its own half and must not overlap another block.
- Unit costs, stats and kinds: `UNITS` in `src/data/units.ts` (`cost` 1-5). `src/sim/scenario.ts` shows how to build a valid `SimInput` (use it as a reference, not in the game).
- Determinism: anything that feeds `SimInput` must be whole numbers; derive the round seed from the match seed and round number with integer maths, never `Math.random`.

**Render and UI:**
- `src/render/board.ts` (`createBoard(map)`), `src/render/camera.ts` (`createCameraController`; `setMode({ kind: 'setup', side })` locks the camera to that side's arc, `{ kind: 'replay' }` for the battle), `src/render/units.ts` (`createUnitLayer(map)`, `add({ id, kind, side, x, y, facing })` places a unit at its block centre; use this for setup placement).
- Battle replay: `createReplayPlayer(parent, map, events, hudRoot)` in `src/render/replay/player.ts`. Call `update(dt, timeSeconds, cameraYaw)` every frame and `dispose()` when the phase ends. `player.clock.ended` says the result is decided; "watch again" is `player.clock.restart()`. It creates its own unit layer; hide the setup layer while it runs.
- The replay HUD (`src/ui/replay-hud.ts`) binds **Space, S, Backspace, Enter** while visible, and the camera binds Q, E, R, F, +, -, 1-9 and Home. Pick setup shortcuts that do not clash, or dispose the replay before setup starts.
- UI style: copy `src/ui/debug.ts` and `src/ui/replay-hud.ts` (cream panels, navy 4 px borders, yellow buttons, rounded font stack). Team A is Orange `#ff8a3d` with a circle marker, team B is Teal `#2fc4c4` with a diamond.
- `src/main.ts` is the debug page today. S5 should give the game its own entry (for example `src/game/app.ts` started from `main.ts`) and keep the debug page reachable (for example with `?debug=1`).

**Commands:** `npm test` (331 tests, about 13 s), `npm run build`, `npm run dev`, `npm run test:browser` (Chromium determinism), `npm run battle:stats [n]`, `npm run replay:fps [seeds]`, `npm run golden:update` (only after a deliberate sim rule change).

## Suggested plan
Interfaces first (director): `src/game/types.ts` with the match state (players, supply, garage of unit records with id, kind, name placeholder, level, banked XP, wrecked flag, stance, round number, phase, whose turn, placements, last battle result) and the phase enum; the pure function signatures for the rules below; `src/data/economy.ts` numbers. Keep `src/game/` free of DOM and Three.js so it is unit-tested headlessly, like `src/sim/`.

| Task | Files | Model | Notes |
|---|---|---|---|
| Economy data | `src/data/economy.ts` | Haiku | Starting supply 30, income winner +8 / loser +5, cap 10 + 2 per round, level and XP surcharges, repair fee 1, garage 20, deploy limit 12 (all placeholders from `02-gameplay.md`) |
| Match rules | `src/game/rules.ts`, `tests/game-rules.test.ts` | Sonnet | Deployment cost, cap and limit checks, placement legality (own half, no overlap), building `SimInput` from both placements, applying `SimResult` (income, Wrecked on, Wrecked off for survivors, half of the battle's XP for the dead, kills), loss check, setup order alternation, round seed |
| Phase machine | `src/game/match.ts`, `tests/match.test.ts` | Sonnet | Phases from `06-tech-architecture.md`; input only accepted in its own phase; serialise to and from JSON for `localStorage` (round-trip test) |
| Setup UI | `src/ui/setup-hud.ts` (+ a placement controller in `src/render/` if needed) | Sonnet | Top bar (round, both supplies, cap left), tray and garage cards, click-to-place on the legal half with a highlight, stance picker, undo, Ready, keyboard shortcuts |
| Screens | `src/ui/screens.ts` | Sonnet | Title (nicknames, seed), hand-over cover, "Both ready, battle!", results (winner, income, survivors, kills and XP, watch again), match end (rematch, title) |
| App wiring | `src/game/app.ts`, `src/main.ts` | Director | Phase to screen, camera mode, board, replay player, save and load |

Run Match rules and Setup UI in parallel once the types exist (different files). Verify each diff yourself, run `npm test` and `npm run build`, and take screenshots of every phase at 1366 x 768 and 1920 x 1080 before calling it done. Finish by playing a whole match in Playwright (scripted clicks and keys) from title to match end, including a reload mid-match.

## Open items carried forward
- **60 fps on real hardware (S4 finish line):** not yet confirmed. The cloud container renders WebGL in software, where the replay runs at the same frame rate as an empty board. Aidan to run `npm run dev` with `?seed=3&battle=1` (or `npm run replay:fps`) on a laptop with integrated graphics.
- Firefox and WebKit are not installed in the cloud container; determinism has only been checked in Chromium.
- Setup camera: at the arc edges the side view crops the near units at the default zoom (S1 note).
- Wrecked visuals (dented, smoking, angry-face icon) are S8; S5 can show a simple badge.
