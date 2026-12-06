---
Date: 2026-12-06
Project: slop-jam
Topic: Game Design Docs and Build Setup
Participants: Aidan, Claude
---

# slop-jam — Game Design Docs and Build Setup — 2026-12-06

## Setup and repo
- Aidan asked Claude to find the `slop-jam` repo; Claude found `awebbnz/slop-jam` (private, push access) and attached and cloned it after Aidan said yes.
- Repo was empty apart from a one-line README.
- Work is on branch `claude/design-docs-1`, pushed to GitHub; nothing merged to `main`, no pull request opened.

## Concept (Aidan)
- Browser-only, turn-based autobattler with local two-device multiplayer.
- Cute, chunky, animated tanks and mechs (oversized legs, heads, cannons), bold outlines, Mario Kart / Pokemon feel, on a rotatable 3rd-person chess-board grid split down the middle (Mechabellum-like).
- Units are placed during setup, then fight automatically until one side has no units left. Units earn XP and upgrades like hero units.

## Technical decisions
- Networking: WebRTC peer-to-peer with QR/code pairing, no server (Aidan chose, on Claude's recommendation).
- Rendering: Three.js with billboard sprites on a tile grid (Aidan chose).
- Deterministic seeded combat simulation run on both devices; only placements, stances and upgrade picks are sent (Claude proposed).
- Camera locked to the 180 degree arc behind your own side; 4 sprite directions (3 unique frames, mirrored) for the MVP (Aidan; Claude explained the frame count).
- 1v1 only, multiplayer only, no bot (Aidan).

## Gameplay decisions
- Dead units return each round as **Wrecked**: slightly more damage, more fragile, keep half the XP banked in that battle; levels and earlier XP never lost; stays Wrecked until the unit survives a battle (Aidan).
- Kill XP is pending for 10 seconds and is lost if the killer dies first (Aidan).
- Round ends when one side has no units; match ends when a player runs out of supply points (Aidan). HQ health was removed (Aidan, Claude explained the old HQ rule).
- One supply pool: not zero-sum, winner earns more than the loser; upgrades paid from the same pool; per-round deployment cap; deployment cost rises with unit level and XP; small repair fee for Wrecked units (Aidan).
- Garage of 20 units, up to 12 deployed at a time (Aidan).
- Terrain: random, asymmetric, heights -2 to +3, same every round; no sheer cliffs (neighbours differ by at most 1) and always passable, with fairness re-rolls (Aidan set the requirement; Claude proposed the generator rules).
- Combat: long range is the most damaging but has delayed landing; movement and timing dodge it; small fast skirmishers close in with machine guns but cannot kill big units alone (Aidan).
- Weapons: artillery, bombs, short-range missiles, small machine guns (Aidan). Minimum range scales with weapon size: MG none, missiles 1, bombs 2, artillery 3 (Aidan).
- Per-unit stances set in setup (Aggressive, Balanced, Defensive), no stance targeting (Aidan).
- Leading shots only via upgrade, ranks of 25% / 50% / 75%, each rank double the previous cost (Aidan).
- Armour: flat per-hit reduction 0 / 1 / 2 / 3, minimum 1 damage; Stompy at 3, Bruno and Shelly at 2 (Aidan confirmed Claude's split).
- Friendly fire off; landing markers on, visible to both players and kept visible in the fog of war (Aidan).
- Shared team vision, no uphill range penalty; high ground affects range and visibility, not damage; +1 range per step up to +2 and +1 sight per step confirmed (Aidan).
- Current 8-unit roster kept: Zippy, Pip, Patch, Shelly, Bruno, Sparky, Boomer, Stompy (Aidan).

## Permissions and hooks
- Pushes were blocked by the permission check; Aidan asked Claude to add a Bash permission, and Claude added `Bash(git push:*)` to `.claude/settings.local.json` and a `.gitignore` entry for that file (Claude).
- The Stop hook repeatedly reported unpushed commits after successful pushes; Claude traced it to a missing local tracking ref and fixed it by fetching the ref (Claude, at Aidan's request).

## Files created or modified (all in `awebbnz/slop-jam`, branch `claude/design-docs-1`)
- Created by Claude: `docs/00-vision.md` to `docs/07-open-questions.md`, `docs/08-build-workflow.md`, `CLAUDE.md`, `.gitignore`, this summary file.
- Modified by Claude: `README.md` (index of the docs).
- Created locally and not committed: `.claude/settings.local.json` (permission rule).

## Next steps
- Start Milestone 1 (board, terrain, camera, placeholder units) in a new session on Opus as director, using Sonnet sub-agents for tasks T1 to T6 (Aidan decided; Claude wrote the instructions in `CLAUDE.md` and `docs/08-build-workflow.md`).
- Early risk checks: WebRTC QR pairing on real phones, cross-browser determinism, frame rate on a mid-range phone (Claude).
- Still open before later milestones: board size and unit footprint, determinism approach (fixed-point vs floats), prototype art approach, combat length cap, economy structure and numbers, terrain midline and fairness re-rolls, hidden placement, touch controls, pairing UX, hosting (listed in `docs/07-open-questions.md`).
- Decide whether to merge the design branch into `main` (open).
