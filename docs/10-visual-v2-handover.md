# 10 - Visual v2 handover: 3D unit meshes, Valley and Golden Hour maps

Status: **approved direction, not built.** Decided by Aidan on 2026-12-07 after reviewing the style mock-ups.
Mock-up source (reference implementation of every model, the sky, lights and props): `docs/mockups/visual-v2.html`. It is a self-contained Three.js page (r170 from a CDN); open it in a browser to see the target look. Treat its code as a sketch to port, not as code to paste: it uses tile size 1 and its own height map.

## Decisions
| Topic | Decision |
|---|---|
| Units | **Real 3D low-poly meshes** replace the 2D canvas billboards. Same 8 units, stats and roles. |
| Maps | Two environment themes: **Temperate Valley** and **Golden Hour**. Toy Diorama+ is dropped. |
| Outlines | Keep inverted-hull outlines on units, but try **dark grey** instead of navy. Default `#2a2c31`; show Aidan navy (`#1d2342`) vs dark grey side by side in V2 and record the pick here. Outline colour is one constant. |
| Team colours | Unchanged: Sunny Orange `#ff8a3d`, Aqua Teal `#2fc4c4`; circle/diamond team markers unchanged. |
| Scope | Render only. No changes under `src/sim/` or to gameplay data. |
| Landscape props | Tiny houses, trees, rocks and other figures **on the playing area**, drawn as **2D sprites** so they read as scenery, clearly apart from the 3D units. About **half a tank's height**. Destructible by shell blasts and by units driving over them; **no gameplay effect**. Destruction **persists for the rest of the match**; destroyed props become rubble sprites. See "Landscape props" below and session V4. |

**Theme choice (decided by Aidan, 2026-12-07): from the map seed.** A small pure function `themeForSeed(seed)` in `src/render/` (for example an even/odd split on a non-negative remainder of the seed) picks Valley or Golden Hour, so both players always see the same theme and the sim is untouched. Add a unit test (deterministic; both themes reachable; negative seeds handled). A `?theme=valley|golden` URL override is allowed for previews and debugging.

## The look (from the mock-up)
- **Units:** flat-shaded `MeshStandardMaterial`, chamfered boxes (`ExtrudeGeometry` with a one-segment bevel) and 6-10 sided cylinders. Team colour is the main paint plus a 72% darker shade; shared gunmetal `#8a93a8`, dark `#3a3f52`, light `#e8ebf1`; one emissive accent per unit (visor `#5df2ff`, Sparky's eye `#ff3d9a`, lights `#ffe27a`, heal `#7dff9b`).
- **Unit concepts** (model forward is +x in the mock-up):

| Unit | Model | Animated parts |
|---|---|---|
| Zippy | buggy, 4 fat wheels, roll cage, twin-MG mini turret, antenna flag | wheels spin, body jiggle, turret |
| Pip | squat tracked hull, octagonal turret, 2 visor "eyes", stubby barrel | track wheels, turret, barrel recoil |
| Patch | capsule body on 4 spider legs, white medic cross, wrench arm | leg steps, body bob, heal ring pulse |
| Shelly | broad tracked hull, emitter dish, translucent hex dome (icosahedron + edges) | dish spin, dome pulse; dome only while shield > 0 |
| Bruno | wide tracks, turret with twin octagonal 4-tube missile pods | turret, pod recoil |
| Sparky | round icosahedron body, big single eye, two bomb racks, bird legs | walk cycle, eye blink, rack recoil |
| Boomer | tracked hull, big mortar tube at ~40 degrees, 4 outrigger legs | outriggers fold/unfold (plant), tube recoil |
| Stompy | big biped, gatling arm (6 spinning barrels), shoulder rocket box, visor | walk cycle, barrel spin (faster when firing), torso sway |

- **Valley theme:** sky dome gradient (top `#3f8fd8`, horizon `#dceef7`, below `#9fc6a0`) with a sun disc; fog `#cfe3ec` 50-170 (rescale to the game's world size); sun `#fff2dc` 2.8 at 50 degrees elevation; hemisphere `#cfe9ff`/`#50703a` 1.0. Grass tops `#76b552`, high ground `#9cc45e`, small per-tile hue/lightness jitter; cliff sides dirt `#8a6646` (rock `#8f9096` from height 3); river banks sand `#d9c48f`; water `#3f9cc4`; ground plane `#5f9a45`; pines, leafy trees, rocks around the board; flattened low-poly hills on the horizon; slow low-poly clouds.
- **Golden Hour theme:** same geometry. Sky `#40598f`/`#ffbf7a`/`#9a6a48`, fog `#f0b98c`, sun `#ffb066` 3.0 at 18 degrees, hemisphere `#ffe2c0`/`#6a5040` 1.0, grass `#9cb35e`/`#c4bb66`, dirt `#8c5a38`, leaves `#d9622a #e8a23a #b8432a #8a9a3a`.
- **Known issue to fix:** under Golden Hour light the teal team reads green. Team colours must still read as orange and teal in both themes (for example, add a little emissive to team materials, or a per-theme team-colour boost). Acceptance: check by eye in screenshots, and sample the hue of a lit teal face (it must stay within about 15 degrees of `#2fc4c4`).
- **Team half tint** on the board stays, but subtle (about 5-6% toward the team colour).
- Renderer: `ACESFilmicToneMapping`, `SRGBColorSpace`, `PCFSoftShadowMap`, one directional light with a shadow camera fitted to the board.

## Current code this touches (read before starting)
- `src/render/units.ts`: `createUnitLayer(map)` returns `UnitLayer` (`add`, `remove`, `clear`, `setPose`, `update(timeSeconds, cameraYaw)`, `dispose`). `UnitPose` gives position, `headingYaw`, `moving`, `flash`, `recoil`, `hpFrac`, `shieldFrac`, `visible`. Health bars, shield bars, team pips, the angry-face icon, smoke puffs (`smokePuff`, tested) and team markers live here and **stay as they are**. Only the sprite (and its flash overlay sprite) is replaced by a mesh.
- `src/render/sprites.ts`: canvas sprite drawing, `chooseFrame`, `unitScale`, `FRAME_FOOT_ANCHOR`, `getUnitFrames`, `getFlashFrames`, `unitPortrait` (card portraits used by `src/app/app.ts`). Keep `unitScale`; sprite frames become unused once meshes ship (delete the unit frames in V3, along with their tests, once the flag is removed; keep the generic canvas drawing helpers, which V4's prop sprites reuse).
- `src/render/board.ts`: one merged vertex-coloured mesh with **`MeshBasicMaterial` (unlit)** plus navy edge lines and a navy slab. The scene has **no lights today**.
- `src/render/layout.ts`: `TILE_SIZE = 0.5`, `STEP_HEIGHT = 0.2`, `BOARD_FLOOR_Y = -0.8`; units stand on 2x2 blocks (1 world unit). **Heading convention:** heading `h` faces `(-sin h, 0, cos h)`. For a model authored facing +x, `mesh.rotation.y = -(h + PI/2)`. Add a unit test for this mapping.
- `src/app/app.ts` (line ~127) and `src/debug-main.ts` create the renderer and set a flat `scene.background`; `src/render/replay/player.ts` drives `setPose`/`update`.
- `src/render/placement.ts` picks with its own invisible pick mesh, so it is unaffected by unit visuals.
- Preview pages `src/preview/units.ts` and `src/preview/board.ts` are the place for visual checks.

**Checked against `main` after S8b (note added 2026-12-07; facts only, no decision above changes):**
- `src/render/board.ts` was **not changed by S8b**. It is the same builder as before: one merged vertex-coloured `MeshBasicMaterial` mesh, navy (`#1d2342`) `LineSegments` and the navy slab, now built at 72 x 48 (3456 columns). "S8b's terrain mesh" below means this mesh at the larger size.
- **Camera (S8b):** the setup view and the six replay presets (`REPLAY_VIEWS`) are fitted to the whole board for 16:9 and refitted on resize; `MAX_DISTANCE` adds zoom-out slack above the largest fit; replay pitch goes down to 20 degrees; setup can pan along x. V1's "never show the edge of the world" must therefore hold at full zoom-out, the lowest pitch and when panned, not only at the presets.
- `src/app/app.ts` creates the renderer and sets `scene.background` at about line 125 on `main` (the S9 branch moves it further down); `src/debug-main.ts` at lines 23-29.
- **Save:** `SAVE_VERSION` is still 3, and `deserializeMatch` keeps fields it does not know, so the optional `propsDestroyed` loads without a version bump, as planned. On the S9 branch, `stateHash` (`src/net/protocol.ts`) hashes the whole `MatchState` and `sync` sends it whole: S9 is to leave render-only fields out (see `09-implementation-plan.md`, "Notes for S9").
- `layout.ts` constants, `UnitLayer` / `UnitPose` and the `sprites.ts` exports listed above still match.

## Sequencing with S8b
S8b (72 x 48 board, camera, terrain mesh performance) **is merged to `main`**, so V1 and V2 can both start. The notes below are kept for context. S9 (two-device mode) runs next and touches the match state and save format: V4's optional `propsDestroyed` field must be coordinated with it (both devices derive it, it is never sent or hashed). Original sequencing:
- **V2 (unit models) can run in parallel with S8b**: it only adds `src/render/models/`, changes the inside of `units.ts`, and adds a portrait renderer.
- **V1 (environment) starts after S8b is merged**: it restyles `board.ts` and must use the 72 x 48 board and S8b's terrain mesh.
- Never hard-code 36 or 24: read the map's width and height.

## Sessions (director: Opus; sub-agents: Sonnet, Haiku for mechanical work)
All work sits behind a render flag, `?style=v2` (read once in `src/app/app.ts` and the preview pages), so `main` keeps the current look until Aidan switches the default.

### V2 - Unit models (can run now, alongside S8b)
Director first writes `src/render/models/types.ts`:
```ts
export interface UnitModel {
  readonly object: THREE.Group;         // origin at the block centre on the ground, forward +x, unscaled
  readonly footprint: number;           // model-space width used to scale to unitScale(kind)
  update(dt: number, t: number, s: { moving: boolean; recoil: number; flash: number; shieldFrac: number }): void;
  dispose(): void;                      // per-instance materials only; shared geometry stays cached
}
export type ModelBuilder = (side: Side, wrecked: boolean) => UnitModel;
```
Tasks:
1. **Shared kit** (`models/kit.ts`): chamfered box, cylinders on x/z axes, limb-between-two-points, tracks, muzzle flash, outline helper (inverted hull: back-face copy scaled to a constant thickness per part, colour from one `OUTLINE_COLOR` constant), and material sets per side (team, team shade, gunmetal, dark, light, emissive accents).
2. **Eight builders**, one file each (`models/zippy.ts` ...), ported from the mock-up. Two units per Sonnet sub-agent, with the kit and interface fixed.
3. **Performance (required, not optional):** S8b's done-when keeps a frame-rate floor on the software renderer with 24 units. Cache geometry per kind and side, and merge every static part into one geometry per material per moving group (`BufferGeometryUtils.mergeGeometries`), outlines included. Target: **at most about 20 draw calls per unit including outlines**, so 24 units are under about 500. Check with `renderer.info.render.calls` and `npm run replay:fps`. The software-renderer floor is fill-rate bound (`09-implementation-plan.md`, replay frame rate), and shadows and outlines add fill: if the floor drops, add a low-quality fallback (shadows off, outlines off) rather than cutting the look.
4. **Wire into `units.ts`:** replace the sprite and flash sprite with the model, scaled by `unitScale(kind) / footprint` (tune by eye on the real board), rotated per the heading test. Map pose fields to parts: `moving` drives wheels, tracks and walk cycles; `recoil` drives barrel and pod kick and the muzzle flash; `flash` drives a white emissive pulse on per-unit material clones; `shieldFrac > 0` shows Shelly's dome; Boomer plants (outriggers down) when not moving. Units cast and receive shadows; keep the blob shadow only until V1 adds real shadows.
5. **Wrecked:** darker, desaturated team paint, one dented or tilted part, and the existing smoke puffs and angry icon.
6. **Portraits:** `unitPortrait(kind, side, wrecked)` renders the model once into a small offscreen WebGL canvas (three-quarter front view, transparent background), crops it and caches the data URL, keeping today's signature so `app.ts` does not change. Fall back to the old canvas portrait if WebGL is not available.
7. **Outline colour check:** render the eight models with navy and with dark grey outlines in `src/preview/units.ts` (`?outline=navy|grey`); Aidan picks; record it in the table above.

Done when: with `?style=v2`, setup and replay show the 3D units on the current board with correct facing in all four replay corner views, the flash, recoil, plant and shield read clearly, portraits show the models, `npm test` and `npm run build` pass, and `npm run replay:fps` is no worse than the floor in `09-implementation-plan.md`.

### V1 - Environment (after S8b is on `main`)
1. `src/data/themes.ts`: the two themes as plain data (colours, light angles and intensities, fog distances, prop palette). Numbers are placeholders like all others.
2. `src/render/environment.ts`: `createEnvironment(map, theme): { object; update(t); dispose() }` with the sky dome shader, hemisphere and sun lights (shadow camera fitted to the map), fog, ground plane, distant hills, clouds, and instanced props (trees, rocks) outside the board edge. Seeded placement with a render-only PRNG (any seeded function; not the sim PRNG).
3. `src/render/board.ts`: switch to a lit material (`MeshStandardMaterial`, flat shading, vertex colours) so it takes shadows; theme colours for tops, sides by height, and sand at the river; per-tile jitter from a hash of (x, y), so it is stable; drop the navy slab and edge lines in v2 (keep them for the old style); a dirt border under the board edge. Keep the `BoardView` interface and the merged single mesh from S8b. Replace the flat river strip with a lightly animated water strip plus stepping stones.
4. `app.ts` and `debug-main.ts`: renderer tone mapping, colour space and shadows; theme from `themeForSeed(mapSeed)` (with the `?theme=` override); remove the flat background when v2 is on.
5. Fix the Golden Hour team-colour issue above.

Done when: both themes render on the 72 x 48 board in setup and replay at 1366 x 768 and 1920 x 1080, the camera's presets never show the edge of the world (fog, hills and the ground plane hide it), units cast shadows onto the terrain, the team halves and the river still read at a glance, and the frame rate holds.

### V4 - Landscape props (after V1)
Depends on V1 (themes and the lit board) and S8b (board size). Director first writes `src/data/props.ts` (kinds, density, cluster sizes, height in world units relative to `unitScale`) and the interface `createPropLayer(map, theme, destroyed: ReadonlySet<number>): { object; setTime(t, timeline?); dispose() }`, plus a pure `propDestroyTicks(props, timeline, map): Map<number, number>` that is unit-tested headlessly.
1. Prop generator (pure, seeded, tested: same seed gives the same props; no props on river rows; houses only on flat ground; at most one per tile).
2. Atlas drawing (intact and rubble frames for every kind, both themes): Sonnet, reusing the canvas helpers from `sprites.ts`.
3. Instanced billboard layer with blob shadows and frame swapping.
4. Destruction from the timeline (blast and run-over rules above), debris puffs in the effects layer, and scrub/skip correctness.
5. Persistence in the match state (optional field, merged in when a battle result is applied), shown in setup; a test that a saved match reloads with the same rubble.

Done when: props render in both themes at both laptop sizes, they are clearly smaller than every unit and clearly sprites, blasts and run-overs turn them to rubble at the right moment (including after scrubbing and skipping), rubble carries over to later rounds and through save/reload, the sim and golden hashes are untouched, and the frame rate holds.

### V3 - Polish and switch-over
- Optional aiming: add an optional `aimYaw?: number` to `UnitPose` (set by the replay from the unit's current target, if the timeline exposes it), so turrets, gatling arms and pods turn toward targets. It is optional so nothing else breaks.
- Explosion and impact restyle to fit the lit scene (keep the cartoon star bursts).
- Aidan reviews; on approval, make v2 the default, remove the flag and the unit sprite code (not the helpers the prop sprites use), and update `01-visual-design.md` (Sprites, Board and the Camera "sprites are billboards" note) to describe the built result.

## Landscape props (decided 2026-12-07)
Scenery on the board itself, on top of the trees and hills around it that V1 adds. The mock-up (`docs/mockups/visual-v2.html`, functions `drawProp`, `genProps`, `knock`, `shellAt`) shows the sprites, sizes, rubble frames, a shell blast and a run-over; port from it.

**Look**
- **2D billboard sprites**, deliberately unlike the 3D units: flat cel colour, one shade and one highlight, a thin outline in the outline colour. They are the old cartoon sprite style, so the drawing helpers in `src/render/sprites.ts` (`Tone`, rounded rects and ellipses, outline pass) can be moved into a prop module and reused instead of deleted in V3.
- **Scale:** a tree or a house is about **half the height of a tank** (Pip or Bruno), and fits inside one tile (units stand on 2x2 blocks). Units must read as giants walking through a toy village.
- **Kinds** (placeholders, each with an intact and a rubble frame): pine tree, round tree, bush, flower patch, small rock, boulder, cottage, hut or barn, haystack, fence segment, well, signpost. Rubble: stump with a few logs, ruined walls with a scorched roof, cracked rock pieces, scattered hay, broken planks.
- **Theme variants:** Golden Hour uses autumn leaf colours and warmer roofs; Valley uses greens. Same shapes. Watch readability: in the mock-up, orange autumn trees compete with the Orange team; keep autumn props toward yellow, red and brown (not `#ff8a3d`-like oranges), and keep them small and flat-shaded so the lit 3D units always stand out.
- **Drawing:** procedural canvas placeholders packed into one texture atlas (as all placeholder art today); a hand-drawn atlas can replace it later.
- A small flat blob shadow under each prop (sprites do not cast real shadows well).

**Placement** (render only, deterministic)
- Generated from the map seed with a render-only seeded function (not the sim PRNG), so both players and every round see the same props. Each prop gets a stable id from its order of generation.
- One prop per tile at most, on about 6% of tiles (placeholder, `src/data/props.ts`), grouped for character: hamlets of 2-4 houses with a fence or well, groves of 3-6 trees, rock clusters, single bushes and flowers. Houses only on flat ground (the tile and its 8 neighbours at the same height); none on the river rows or the stepping stones.
- Props never block anything: placement, movement, line of sight and targeting ignore them. During setup, the placement highlight and ghost draw over them.

**Destruction** (render only, decided from the replay's events; the sim never knows props exist)
- **Blast:** a shell, bomb or missile `land` event knocks over every intact prop whose tile centre is inside its splash radius (for a shot with no splash, the landing tile only). Machine guns never affect props.
- **Run over:** a unit whose 2x2 footprint covers a prop's tile flattens it.
- At replay start, compute each prop's destroy tick from the whole timeline (land events, plus unit positions per tick for run-overs). The prop shows intact before that tick and rubble from it onward, so scrubbing backwards and Skip both work. At the destroy tick, play a small debris puff (reuse the effects layer's puffs) with leaves, bricks or stones in the prop's colours.
- **Persistence:** destroyed props stay rubble for the rest of the match. Record the destroyed prop ids as a sorted array of whole numbers in the match state: an optional, render-only field (for example `MatchState.propsDestroyed?: readonly number[]`, missing = none, so old saves load without a version bump). It is never a sim input and never part of any hash. Add the round's newly destroyed ids when the battle's result is applied (not when the replay finishes playing), so skipping the replay changes nothing. Rubble is not destroyed again. Setup shows the current intact/rubble state.
- In two-device mode (S9) both devices compute the same destruction from the same deterministic events, so nothing needs to be sent.

**Performance:** the 72 x 48 board holds about 200 props. Draw them as one instanced billboard mesh with the atlas (a per-instance frame index attribute; yaw-only facing so they do not tilt with the camera), one draw call, not 200 `THREE.Sprite`s. Swapping to rubble changes the instance's frame index.

## Sub-agent prompts
Use the template in `08-build-workflow.md`. Each prompt names: the files it may touch (for example `src/render/models/pip.ts` and `bruno.ts` only), the interface above, the mock-up section to port (function `B.pip` and `B.bruno` in `docs/mockups/visual-v2.html`), the draw-call budget, and "do not edit `units.ts`, `layout.ts`, `src/sim/` or `src/data/`". The director reviews every diff and screenshots each model in the preview page before accepting it.
