---
Date: 2026-12-06
Project: slop-jam
Topic: Implementation Plan and S1 Milestone Build
Participants: Aidan, Claude
---

# slop-jam — Implementation Plan and S1 Milestone Build — 2026-12-06

## Planning
- Aidan asked Claude to pick up the handoff and plan the build, using Fable instead of Opus to direct the hardest sessions and Sonnet or lower for all sub-agents.
- Claude wrote `docs/09-implementation-plan.md`: difficulty ranking, sessions S1-S9, kickoff prompts. Fable directs the sim core, combat rules, upgrade mechanics and (later) networking; Opus directs the rest; Haiku only for mechanical tasks (Claude).
- Aidan proposed a single-device turn-based game first; Claude agreed it was simpler and removed networking from the first release (Aidan decided).

## Design decisions
- Hot-seat on one laptop: players take turns to set up behind a hand-over screen, then watch the battle together as a replay; two-device WebRTC play deferred to after the first release (Aidan).
- Setup camera locked to the 180 degree arc behind the active player (Aidan).
- No fog of war drawn in the replay; vision still exists in the sim for targeting (Aidan; Claude clarified the sim part).
- Laptop first: larger screens, mouse and keyboard; no phone or touch for the first release (Aidan).
- Whole numbers only in the sim (Aidan, on Claude's recommendation).
- Board first changed to 18 x 12 (wider, shallower), then to 36 x 24 small tiles for smoother hills, keeping the same world size (Aidan; Claude chose to keep the world size and halve tile size).
- Hills only, heights 0 (flat) to 5 (peak), no pits (Aidan).
- No 1x1 orphan tiles: no single-tile peaks, holes or steps (Aidan; Claude extended it to single-tile steps).
- Units occupy 2x2 tiles; all tile-based numbers doubled (Aidan, on Claude's recommendation).
- Replay camera swings between six preset views: 45 degree isometric views from the four corners and neutral left/right side views (Aidan; Claude added keys 1-6, Q/E, drag and panel arrows).
- 8-neighbour slope rule, so diagonals also differ by at most 1 step (Claude).

## Build (S1, Claude as director on Opus)
- Claude wrote the shared interfaces (`src/sim/types.ts`, `src/data/terrain.ts`, `src/render/layout.ts`), then ran sub-agents: T1 scaffold (Haiku), T7 determinism spike, T2 PRNG and terrain, T3 board renderer, T4 camera, T5 placeholder units, T6 debug panel and app wiring, and the replay preset views (all Sonnet).
- Claude reviewed every result, ran the tests and builds, checked screenshots, and adjusted: stronger height and team tints, taller steps, terrain hill tuning (three rounds), rounder octagonal hills, orphan removal, replay camera framing.
- Milestone check passed: 46 tests, build, sim purity rules, terrain hashes identical in Node and Chromium for 200 seeds, setup arc clamp on both sides, all six replay views fit the board, no console errors (Claude).
- Claude sent Aidan screenshots of the six replay views.

## Files created or modified (branch `claude/wizardly-davinci-e54my9` in `awebbnz/slop-jam`, pushed, not merged)
- Created by Claude and sub-agents: `docs/09-implementation-plan.md`, project scaffold (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`), `src/sim/` (types, prng, terrain), `src/data/terrain.ts`, `src/render/` (layout, board, camera, sprites, units), `src/ui/debug.ts`, `src/main.ts`, `src/preview/` and `preview/` pages, `tests/` (smoke, prng, terrain, camera, sprites), `spikes/determinism/`, this summary.
- Modified by Claude: `CLAUDE.md`, `README.md`, `.gitignore`, `docs/00` to `docs/08` (hot-seat, laptop, camera, board, terrain, footprint, doubled numbers, determinism).
- Local only, not committed: `screenshots/` (the six replay views).
- Aidan did not edit files directly.

## Next steps
- Merge the branch to `main` (or start S2 from the branch) before the next session (open, Aidan to decide).
- Run S2 (sim core) in a new session with Fable as director, using the kickoff prompt in `docs/09-implementation-plan.md` (Aidan).
- Follow-ups listed in `docs/09-implementation-plan.md` under Status and handoff: 2x2 sprite placement and interpolated positions in S4, camera distance rechecks, art pass values (Claude).
- Leftover empty file `/pw-check.cjs` at the container root from a sub-agent; harmless, disappears with the container (Claude).
