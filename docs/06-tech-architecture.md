# 06 - Tech Architecture

## Stack
- **TypeScript + Vite** (static build, deployable to GitHub Pages)
- **Three.js** for the 3D board, camera, and billboard sprites (`THREE.Sprite` or instanced quads with a custom shader for facing-frame selection)
- **Vitest** for unit tests, especially the simulation
- DOM/CSS for HUD and menus (simpler and more accessible than drawing UI in WebGL)
- Two-device play (S9): `qrcode-generator` and `jsqr`, both loaded on demand; no SDP compression library (compact codes instead, see `05-networking.md`)
- No backend, no database

## Module layout (proposed)
```
src/
  sim/        pure TS, no DOM/Three: terrain generation (seeded height map), line of sight, projectile arcs, units, stats, targeting, pathfinding on a height grid, PRNG, step(), hashState()
  game/       match state machine (phases), economy, XP/upgrade rules, round results (pure, no DOM/Three)
  app/        the game app: wires game/ to render/ and ui/ (phases to screens, camera, save/load)
  net/        two-device mode (S9): pairing codes, peer connection, protocol, session state machine, validation
  render/     Three.js scene, board, camera controls, sprite atlas, VFX, replays sim events
  ui/         setup HUD, unit cards, results, menus (DOM components)
  data/       unit definitions, upgrade cards, tuning constants (JSON/TS)
  assets/     sprite atlas, audio
tests/        sim determinism, economy, protocol
docs/         design documents
```

## Key principles
- **Sim/render separation:** the simulation emits an event stream (`move`, `fire`, `hit`, `die`, `xp`) which the renderer plays back. The sim never touches Three.js, so it can be tested headlessly and a battle can be replayed exactly from its inputs.
- **Whole-number sim:** **Whole numbers only in the simulation.** Every value in sim state is an integer: positions as tile coordinates plus integer sub-tile progress (1/1000 tile), HP and damage as integers, percentages and multipliers as integer basis points (10000 = 100%), times in ticks. Distances use grid metrics or an integer square root, never `Math.sqrt`. Division rounds down explicitly (`Math.floor` or `| 0` on safe ranges). No `Math.random`, no trig or other transcendental functions, no floats in anything that is hashed. Floats are fine in `src/render/` and `src/ui/`.
- **Data-driven units:** stats, upgrades, and costs live in data files so balance can change without touching logic.
- **Phase state machine:** `Title -> Setup (first player) -> Handover -> Setup (second player) -> Battle replay -> Results -> Upgrade -> (Setup | MatchEnd)`; player input is only accepted in the phase it belongs to.
- **Determinism tests:** run the same seeded battle twice (and in Node and a browser) and assert identical hashes; run in CI. `npm test` checks 40 scripted battles (and 20 more with random upgrades) against golden hashes in `tests/golden/sim-hashes.json`; `npm run test:browser` runs the same battles in Chromium and compares; `npm run golden:update` regenerates the golden file after a deliberate rule change.
- **Sim API (`src/sim/sim.ts`):** `createBattle(input, rules)` builds the world and tick-0 state, `step(world, state)` advances one tick and returns its events, `simulate(input, rules)` runs a whole battle and returns events, final state, hashes and winner. The order of phases inside a tick is fixed in the header of `sim.ts`. `SimInput` is plain data (map, round seed, units with stances and effect ids); rules (unit, weapon and effect definitions, tuning) come from `src/data/` through `src/sim/rules.ts`.
- **Effects are the extension point:** upgrades, Wrecked and timed statuses are `EffectDef`s (stat modifiers plus optional hooks: battle start, periodic, fire, projectile tick, land, modify damage dealt/taken, damage dealt/taken, kill, death, expire). Hooks change the battle only through `SimContext`. New mechanics should be added as effects, not as edits to the tick loop.

- **Upgrades (built in S6):** `src/data/upgrades.ts` is the table (`UpgradeDef`: id, name, card text, tier, minimum level, price per rank, and the `EffectDef` the sim runs). Stat-only upgrades are modifiers; the others get their hooks from `src/sim/upgrades/projectiles.ts` (Cluster Shot, Barrage, Delayed Fuse, Homing) and `src/sim/upgrades/reactive.ts` (Hot Rounds, Armour Piercing, Squad Spirit, Sticky Bomb, Reactive Armour, Earthquake, Afterimage), which take their numbers as parameters. Statuses applied mid-battle (`slowed`, `stunned`) are in `src/data/effects.ts`. Four mechanics needed a rule in the tick loop, each switched by a stat that is 0 without the upgrade: `retreatHpBp` (Hit and Run), `stun`, `healTargets` (Group Hug), `highRange` (Spotter). New events: `aim` (a projectile's landing point moved) and `proc` (an ability triggered, with its radius). `EffectDef.kinds` and `excludes` are checked by `createBattle`. `src/game/upgrades.ts` has the purchase-side helpers (pool by kind and level, next price, why a purchase is blocked, canonical order). `scriptedBattle(seed, { upgrades: true })` gives every unit random legal upgrades; 20 such battles are in the golden file. `node scripts/event-fingerprint.mjs` prints a fingerprint of the whole event stream, for refactors that must not change behaviour.

## Battle replay (built in S4)
- **Events only:** `src/render/replay/timeline.ts` (`buildTimeline(events)`) turns `simulate()`'s `SimEvent[]` into per-unit keyframes (positions, steps, smooth headings) and discrete series (hp, shield, target, hits, fires, death), plus the list of shots. `unitsAt(t)`, `shotsAt(t)` and `eventsIn(a, b)` answer for any fractional playback time `t` in ticks. Interfaces in `src/render/replay/types.ts`.
- **Everything drawn is a function of `t`:** the clock (`clock.ts`) owns `t`, play/pause, 1x/2x/4x, restart, skip and seek; the player (`player.ts`) poses units (`units.ts` `setPose`: position, heading, move and recoil animation, hit flash, health and shield bars) and calls the effects layer (`effects.ts`: projectiles and trails, landing markers, bursts, damage and heal numbers, death puffs, XP stars, shield bubbles) with the same `t`. Effects keep no state between frames, so seeking, restarting and 2x speed never drift from the battle. The HUD is DOM (`src/ui/replay-hud.ts`).
- **Coordinates:** replay positions are tile-centre floats (`layout.ts`: tile x's centre is x, a unit block's centre is origin + 0.5, millitile m is m / 1000 - 0.5).
- **Billboard offsets:** anything that must sit above or beside a sprite on screen (health bars) is offset with `sprite.center`, not with a world position, so camera yaw and pitch do not move it.
- **Upgrade visuals (S7):** the timeline tracks statuses from `effect` events (`ReplayUnitState.statuses`: id, stacks, since) and the starting shield from the `spawn` event (`ReplayUnitInfo.maxShield`, so Thick Bubble draws a full 100 bubble). The effects layer draws `proc` events as expanding ground rings of the ability's radius (Earthquake sandy with dust, Reactive Armour orange with a burst, Emergency Repair green with "+" sparkles; Afterimage is ghost images and a "MISS"), and statuses on living units: stunned (stars circling the head), slowed (a goo disc and drips at the feet), Killing Spree (one small flame-star per stack).
- **Debug entry point:** the debug page's Battle! button (or `?seed=N&battle=1`) runs `scriptedBattle(seed, { maxTicks: 1800 })` and plays it. `window.__replay` exposes the player for scripts. `npm run replay:fps` measures frame rate at 1366 x 768 and 1920 x 1080.

## Match loop (built in S5)
- **Pure core:** `src/game/types.ts` (MatchState, PlayerState, UnitRecord, SetupDraft, BattleInput, RoundSummary), `src/game/rules.ts` (costs, cap, placement legality, recruit, discard, `buildBattleInput`, `resolveRound`, `matchEndCheck`), `src/game/match.ts` (`newMatch`, `reduce(state, action)`, `battleResult`, save/load). Economy numbers in `src/data/economy.ts`, names in `src/data/names.ts`.
- **Phases:** handover -> setup (first) -> handover -> setup (second) -> battleReady -> battle -> results -> handover (next round) or matchEnd. The Title screen sits outside the match. There is no Upgrade phase: level-up offers are bought inside each player's setup (S7, see "Progression" below).
- **Battle once:** the second Ready simulates the battle and resolves the round immediately (garage, supply, XP, Wrecked); the replay re-runs the same input (`battleResult`, memoised), so a reload during the replay or results never applies a round twice.
- **Sim ids:** each side's placements are sorted by unit id and interleaved, A first in odd rounds and B first in even rounds, so neither side always wins contested tiles.
- **App:** `src/app/app.ts` owns the renderer, camera, board, placement controller (`src/render/placement.ts`), setup HUD (`src/ui/setup-hud.ts`), screens (`src/ui/screens.ts`) and replay player. It saves to `localStorage` after every state change; a reload during a setup resumes at that player's hand-over cover. `window.__game` exposes `getState`, `dispatch`, `selectCard` and `clickTile` for scripted tests. The debug page is `?debug=1` (or `?seed=N&battle=1`).

## Progression (built in S7)
- **Records:** `UnitRecord.upgrades` (`EffectRef[]` in canonical order, stacks = rank) and `UnitRecord.offer` (`UpgradeOffer`: the level that unlocked it and up to 3 upgrade ids, or null). `SetupDraft.purchases` holds this setup's buys (one per unit); `draftUnits` returns the records with them applied, so the budget, `buildBattleInput` and `resolveRound` all see the same units.
- **Rules:** `src/game/progression.ts` (`drawOffer`, `offerSeed`, `unitTitle`, `displayName`, `nextLevelXp`); `src/game/rules.ts` (`buyUpgrade`, `cancelPurchase`, `purchasePrice`, `upgradeSpent`; `draftBudget` gains `upgradeSpent` and `supplyLeft`). `resolveRound` charges the purchases (`SideRoundLine.upgrades`), draws a new offer for every fielded unit that levelled up (seeded from `BattleInput.roundSeed`), and sets `UnitRoundLine.title` / `newTitle`. `buildBattleInput` puts `wrecked` first, then `canonicalUpgrades(record.upgrades)`.
- **Save format 2:** `deserializeMatch` migrates a version 1 save (no upgrades, offers, purchases or titles) by filling in empty defaults.
- **UI:** the setup HUD shows offer badges on garage cards and an upgrade panel (`UnitPanelModel`) for the selected unit; the app builds the panel model from the rules above.

## Polish (built in S8)
- **Art:** `src/render/sprites.ts` draws every unit procedurally with a stamped outer outline (thicker than interior lines), faces on front views, and a Wrecked variant (`getUnitFrames(kind, side, wrecked)`: dents, cracks, soot, tape, bent flag, angry brows). `unitPortrait(kind, side, wrecked)` gives a data-URL portrait that the app passes to the setup HUD and screens as a `PortraitFn` (`src/ui/portrait.ts`), so the UI modules stay free of canvas code.
- **Unit layer:** `UnitSpec.wrecked` adds smoke puffs (`smokePuff`, pure) and an angry-face icon. Base markers are a filled disc (Orange) or diamond (Teal) with a bold ring, and the health bar starts with the same shape.
- **Replay:** `createReplayPlayer(..., { wrecked, onAdvance })`: the app passes the sim ids that start Wrecked (from `BattleInput.units[].effects`) and gets each played tick range for sound.
- **Audio:** `src/audio/` is Web Audio only, no files: `engine.ts` (`createAudioEngine`: locked until the first pointer or key press, mute saved in `localStorage`, SFX and music buses into a compressor), `music.ts` (calm and battle loops with a lookahead scheduler), `cues.ts` (`replayCues`: pure mapping from sim events to thinned sound cues), `src/ui/audio-toggle.ts` (top-left button, M key). The app plays UI sounds, phase jingles and replay cues (footsteps at most one per 0.3 s).
- **Screens:** compact results tables with portraits and chips; the match end has a round strip, stats (rounds won, supply, kills, units lost, damage dealt) and the top three units (`MatchEndInfo.topUnits`, `history`).

## Bigger board and battle pacing (built in S8b)
- **Board size** comes from `TERRAIN.width/height` in `src/data/terrain.ts` (72 x 48); hill feature counts and radii are data there too. Nothing else hard-codes the size.
- **End rule:** `COMBAT.maxTicks` (6000) is a safety cap that ends in a draw (`endReason: 'timeout'`); no HP tiebreak. `SimState.lastHitTick` and `defensiveReleasedAt` drive the Defensive release (TICK ORDER 9 in `sim.ts`, a `release` event).
- **Pathfinding speed:** `src/sim/pathfind.ts` keeps module-level scratch buffers (g, parent, closed and heap positions with a generation stamp, so nothing is cleared between searches), a decrease-key binary heap on one exact integer key (f * 2^21 + h, then node index), block heights cached per `HeightMap` and an octile heuristic. Searches are not re-entrant (an `isGoal` callback must not search). `node scripts/path-bench.mjs` measures it (20.2 s -> about 4.5 s for its six battles).
- **Save version 3:** saves from before S8b are refused, since the same seed now builds a different board.
- **Camera:** see Rendering notes.

## Two-device mode (built in S9)
Design and protocol: `05-networking.md`. Modules:
- **`src/net/` (pure apart from `transport.ts`):** `protocol.ts` (message types, the phase rules in its header, `commitHash`, `stateHash`, `rulesFingerprint`), `session.ts` (`sessionStep(state, input) -> { state, send, refused }`: a pure state machine with no network, clock, storage or `Math.random`, so two sessions can be wired back to back in tests; `resolveNetRound` / `advanceNetRound` reuse the hot-seat reducer; snapshot `serializeSession` / `restoreSession`), `validate.ts` (`parseMessage`, `parseDraft`, `validateDraft`), `canonical.ts` (canonical JSON), `sha256.ts`, `sdp-codec.ts` (compact pairing codes), `transport.ts` (WebRTC: `createHostLink`, `createGuestLink`).
- **`src/app/net-play.ts`:** owns the link and the session, pings, liveness and the `sessionStorage` snapshot. **`src/app/app.ts`:** `startNet`, `endNet` and `netSync` (derives this device's local `MatchState` view from the session: its own setup on its own half, the resolved round, the match end), plus guarded `if (net)` branches in `save`, `dispatch`, `tryCard`, the match-end buttons and the title. Hot-seat paths are unchanged.
- **`src/ui/net-screens.ts`** (pairing wizard, waiting card, notice, connection chip) and **`src/ui/qr.ts`** (draw, scan).
- **Tests:** `tests/net-session.test.ts`, `net-validate`, `net-sdp-codec`, `net-sha256`, `net-screens`. Browser checks: `node scripts/net-pairing-check.mjs` (wizard and transport) and `npm run test:net` (`scripts/net-e2e.mjs`: two pages play whole matches through the real app and compare state hashes every round)); `npm run test:hotseat` (`scripts/hotseat-e2e.mjs`) checks that a hot-seat match still plays end to end on the production build.

## Rendering notes
- Orthographic-feeling perspective camera with `OrbitControls`-style limits (custom: arc-clamped mode for setup, six preset views for the replay, mouse and keyboard input). Since S8b the default distances are fitted, not fixed: `fitDistance` in `src/render/camera.ts` finds the smallest distance at which given points project inside screen bounds; the setup fit covers the player's half after the app's view offsets (`SETUP_VIEW_SHIFT` up, clear of the card tray, and `SETUP_VIEW_SHIFT_X` left, clear of the side panel), the replay presets cover the whole board. The controller refits on resize and keeps the user's zoom ratio; setup can pan along x within half the board width.
- Billboard sprites with a per-unit facing-frame lookup based on camera yaw.
- Draw order handled by depth with alpha-tested sprites; blob shadows as flat decals.
- Target 60 fps on a mid-range laptop with integrated graphics: ~100 units max, texture atlas, instancing, no post-processing initially.

## Build and deploy
- `npm run dev` (local), `npm run build`, `npm test`.
- `.github/workflows/deploy.yml` (S8): on push to `main` (or by hand), runs `npm ci`, `npm test`, `npm run build` and publishes `dist/` to GitHub Pages. One-time setting: repository Settings, Pages, Source "GitHub Actions". `vite.config.ts` uses `base: './'`, so the site works under the `/slop-jam/` path.

## Milestones
1. **M0 Skeleton:** Vite + Three.js, rotatable checker board, placeholder sprites.
2. **M1 Sim:** deterministic battle between two scripted squads, with tests, rendered from events.
3. **M2 Setup loop:** supply, placement UI, hot-seat match on one laptop with hand-over screens.
4. **M3 Pairing (S9):** WebRTC QR pairing, commit-reveal, hash checks, reconnect. After the first release.
5. **M4 Progression:** XP, level-up, upgrade cards.
6. **M5 Polish:** art pass, audio, results screens, tuning.
