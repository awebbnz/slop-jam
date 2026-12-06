# 08 - Build Workflow

How we build the game, starting with the first milestone.

## Roles
- **Director (main session, Opus or Fable per `09-implementation-plan.md`):** owns the plan. Defines interfaces and shared types first, writes task prompts, spawns sub-agents, reviews their diffs, runs tests and the build, resolves conflicts, commits and pushes.
- **Sub-agents (Sonnet, or Haiku for mechanical tasks; never Opus or Fable):** each implements one bounded task from a self-contained prompt. They do not change interfaces, docs or files outside their task without asking the director.

## Rules for the director
1. Write the shared interfaces and types **before** spawning anything that depends on them.
2. One task, one set of files. Run tasks in parallel only if their files do not overlap.
3. After each sub-agent returns: read the diff, run `npm test` and `npm run build`, and check the acceptance criteria yourself. Send it back for fixes if it fails.
4. Commit after each verified task.
5. If a design question comes up that the docs do not answer, stop and ask the user. Record the answer in `docs/07-open-questions.md`.

## Milestone 1 (M0 in `06-tech-architecture.md`): board, terrain, camera, placeholder units
**Status: done (S1).** The grid, heights and camera changed during the session (36 x 24 tiles, heights 0..5, six replay presets); the table below is the original plan, see `09-implementation-plan.md` Status and handoff for what was built.

**Goal:** open the page and see a stepped, randomly generated terrain board with checker colouring, a rotatable camera locked to the arc behind your side, and placeholder animated units standing on it. No gameplay yet.

### Shared interfaces (director writes these first)
- `src/sim/types.ts`: `HeightMap = { width: number; height: number; heights: Int8Array }` (heights 0 to +5, index `y * width + x`), `Side = 'A' | 'B'`, `Facing` (0-3).
- `src/sim/terrain.ts` exports `generateTerrain(seed: number): HeightMap` and `hashHeightMap(map: HeightMap): number`.
- `src/render/` modules receive a `HeightMap` and never generate terrain themselves.

### Tasks
| # | Task | Files | Depends on | Acceptance |
|---|---|---|---|---|
| T1 | Project scaffold: Vite, TypeScript (strict), Three.js, Vitest, npm scripts (`dev`, `build`, `test`), `.gitignore` for `node_modules` and `dist` | root config, `index.html`, `src/main.ts` | none | `npm run build` and `npm test` succeed; page shows a blank Three.js canvas |
| T2 | Seeded PRNG (mulberry32) and terrain generator, per `docs/02-gameplay.md` Terrain: 36 x 24, heights 0..+5 (no pits), asymmetric, neighbours differ by at most 1, every tile reachable from both deployment zones, at least one 2-wide corridor across the midline, fairness re-roll checks | `src/sim/prng.ts`, `src/sim/terrain.ts`, `tests/terrain.test.ts` | interfaces | Tests: same seed gives same hash; 1000 seeds all satisfy the neighbour and connectivity rules; fairness checks hold |
| T3 | Board renderer: stepped tile columns with darker side faces, checker colouring, per-height tint, team tint on each half, midline marker | `src/render/board.ts` | T1, interfaces | Screenshot shows readable heights; changing the seed changes the board |
| T4 | Camera controls with two modes: **setup** (orbit locked to the 180 degree arc behind the active player's side, tilt 35-65 degrees, zoom limits) and **replay** (six preset views: four corner isometric views and left/right side views, smooth swings, tilt and zoom limits, reset key). Mouse/trackpad drag, scroll zoom, keyboard Q/E R/F +/- Home | `src/render/camera.ts` | T1 | Setup mode cannot be rotated past the arc; replay mode swings between the six presets and resets to the default side view; works with mouse and keyboard |
| T5 | Placeholder units: procedural layered-part sprites (legs, body, head, cannon) as billboards at tile height with blob shadow, 4-direction frame selection from `heading - camera yaw`, idle bob | `src/render/units.ts`, `src/render/sprites.ts` | T1, T3 | A handful of units of different types stand correctly on different heights and turn as the camera rotates |
| T6 | Debug UI: seed input, regenerate button, side toggle (A/B), camera mode toggle (setup/replay), placeholder unit spawner | `src/ui/debug.ts` | T3-T5 | Controls change what is rendered |

Suggested order: director does the interfaces; **T1 first**; then **T2, T3, T4 in parallel** (different files); then **T5**; then **T6**; then the director integrates.

### Verification (director)
- `npm test` and `npm run build` pass.
- Run the dev server and take screenshots with the pre-installed Playwright Chromium at 1366 x 768 and 1920 x 1080. Check the board, height tinting, camera arc limit, replay camera mode and units.
- No console errors.

## Sub-agent prompt template
```
You are implementing one task in the slop-jam repo.
Read: CLAUDE.md, docs/02-gameplay.md (the relevant sections), docs/06-tech-architecture.md.
Task: <T#: description>
Files you may create or edit: <list>. Do not edit any other file.
Interfaces you must match: <paste the exact types/signatures>.
Acceptance criteria: <list>.
Rules: TypeScript strict; no Math.random in src/sim; keep numbers in data files; do not change docs.
When done, run npm test and npm run build, and report: what you changed, how you verified it, and anything you were unsure about.
```

## Kickoff prompt for the new session
> Read CLAUDE.md and docs/08-build-workflow.md, then start Milestone 1. You are the director on Opus: define the shared interfaces, then spawn Sonnet sub-agents for T1 to T6 as described, review and verify each result, and commit and push to a `claude/` branch.
