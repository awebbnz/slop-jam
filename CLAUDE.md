# slop-jam: working instructions

This repository holds the design and (soon) the code for a browser-based, hot-seat (two players, one laptop), turn-based tank/mech autobattler (working title *Tiny Tanks Tactics*).

## Read first
The design docs in `docs/` are the source of truth. Read `docs/00-vision.md` to `docs/07-open-questions.md`, `docs/08-build-workflow.md` and `docs/09-implementation-plan.md` before changing anything (and `docs/10-visual-v2-handover.md` for visual work). If a decision changes, update the relevant doc in the same commit.

## How we build: director plus sub-agents
- **The main session acts as the director and runs on Opus, or on Fable for the sessions `docs/09-implementation-plan.md` marks as hard** (sim core, combat rules, upgrade mechanics, and later networking). It plans, defines interfaces and types, splits work into small tasks, reviews every sub-agent result, runs the tests and the build, and integrates.
- **Sub-agents run on Sonnet or lower, never Opus or Fable** (use the Agent tool with the Sonnet model; Haiku for mechanical tasks such as transcribing data tables or running checks). The director gives each one a self-contained prompt: the goal, the files it may touch, the interface it must match, the acceptance criteria, and what it must not change. Sub-agents implement; they do not make design decisions.
- Run independent tasks in parallel only when they touch different files. Interfaces between tasks are written by the director first.
- The director reads the diff and runs the checks before accepting any sub-agent work. Do not trust a report without verifying.
- See `docs/09-implementation-plan.md` for the session plan and difficulty ranking, and `docs/08-build-workflow.md` for the M0 task breakdown and a prompt template.

## Engineering rules
- TypeScript, Vite, Three.js, Vitest. Static site, no backend.
- **Sim and render are separate.** Everything under `src/sim/` is pure TypeScript with no DOM or Three.js, deterministic, and testable headlessly.
- **Determinism:** whole numbers only in sim state (sub-tile positions in 1/1000 tile, percentages in basis points, times in ticks, integer square root), no `Math.random` (use the seeded PRNG), fixed timestep, stable iteration order, no trig or floats in anything hashed. See `docs/05-networking.md`.
- Game data (units, weapons, upgrades, economy numbers) lives in data files under `src/data/`, not in logic. All numbers in the docs are placeholders.
- Keep placeholder art procedural until real sprites exist.

## Git
- Work on a branch named `claude/<topic>`; do not push to `main` unless asked.
- Commit in small steps with clear messages and push when a task is verified.
