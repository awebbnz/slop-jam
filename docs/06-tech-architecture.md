# 06 - Tech Architecture

## Stack
- **TypeScript + Vite** (static build, deployable to GitHub Pages)
- **Three.js** for the 3D board, camera, and billboard sprites (`THREE.Sprite` or instanced quads with a custom shader for facing-frame selection)
- **Vitest** for unit tests, especially the simulation
- DOM/CSS for HUD and menus (simpler and more accessible than drawing UI in WebGL)
- Small helpers: a QR generator, a QR decoder fallback, `pako`/`CompressionStream` for SDP compression
- No backend, no database

## Module layout (proposed)
```
src/
  sim/        pure TS, no DOM/Three: terrain generation (seeded height map), line of sight, projectile arcs, units, stats, targeting, pathfinding on a height grid, PRNG, step(), hashState()
  game/       match state machine (phases), economy, XP/upgrade rules, round results
  net/        peer connection, pairing (offer/answer codec), protocol, commit-reveal, desync check
  render/     Three.js scene, board, camera controls, sprite atlas, VFX, replays sim events
  ui/         setup HUD, unit cards, results, menus (DOM components)
  data/       unit definitions, upgrade cards, tuning constants (JSON/TS)
  assets/     sprite atlas, audio
tests/        sim determinism, economy, protocol
docs/         design documents
```

## Key principles
- **Sim/render separation:** the simulation emits an event stream (`move`, `fire`, `hit`, `die`, `xp`) which the renderer plays back. The sim never touches Three.js, so it can be tested headlessly and run identically on both devices.
- **Data-driven units:** stats, upgrades, and costs live in data files so balance can change without touching logic.
- **Phase state machine:** `Lobby -> Setup -> Reveal -> Battle -> Results -> Upgrade -> (Setup | MatchEnd)`; every network message is validated against the current phase.
- **Determinism tests:** run the same seeded battle twice (and in Node and a browser) and assert identical hashes; run in CI.

## Rendering notes
- Orthographic-feeling perspective camera with `OrbitControls`-style limits (custom to support touch twist).
- Billboard sprites with a per-unit facing-frame lookup based on camera yaw.
- Draw order handled by depth with alpha-tested sprites; blob shadows as flat decals.
- Target 60 fps on mid-range phones: ~100 units max, texture atlas, instancing, no post-processing initially.

## Build and deploy
- `npm run dev` (local, HTTPS via Vite plugin for camera testing), `npm run build`, `npm test`.
- GitHub Actions workflow to build and publish to GitHub Pages on push to `main`.

## Milestones
1. **M0 Skeleton:** Vite + Three.js, rotatable checker board, placeholder sprites.
2. **M1 Sim:** deterministic battle between two scripted squads, with tests, rendered from events.
3. **M2 Setup loop:** supply, placement UI, hot-seat match on one device.
4. **M3 Pairing:** WebRTC QR pairing, commit-reveal, hash checks.
5. **M4 Progression:** XP, level-up, upgrade cards.
6. **M5 Polish:** art pass, audio, results screens, tuning.
