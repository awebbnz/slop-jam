# 01 - Visual Design

## Style summary
Cute, chunky, fully animated tanks and mechs: deliberately **not realistic**. Proportions are exaggerated, with oversized legs, big heads and huge cannons on small bodies (think toy figures). Thick dark outlines, flat colour with one soft shade tone and one highlight, no gradients or textures. Faces are optional but encouraged: a small expressive "eye" or visor on each unit makes them characters.

## Sprites
- **Outline:** 3 px deep navy (`#1d2342`), never pure black. Thicker on the silhouette than on interior detail.
- **Shading:** 3 tones per colour (base, shade, highlight), cel style.
- **Proportions:** roughly 1 tile wide, squat and round. Silhouettes must differ by shape first, colour second (accessibility).
- **Team colours:** Team A *Sunny Orange* `#ff8a3d`, Team B *Aqua Teal* `#2fc4c4`. Team colour appears on the hull and a flag/antenna so units are readable from any angle.
- **Facing:** the displayed frame is chosen from `(unit heading - camera yaw)`. MVP uses 4 directions (back, front, side, mirrored for left/right) = 3 unique frames per unit. Note that the camera arc limit does not remove the need for front and back views: units move in every direction during battle, so relative headings still cover 360 degrees. 8 directions (5 unique frames mirrored) is a later upgrade.
- **Animation:** idle bob (2 frames), move (wheel/tread squash, 2-4 frames), fire (recoil 2 frames), hit flash (white tint), destroy (puff of stars and a spinning cap). Squash and stretch on everything.
- **Animated parts:** because legs, heads and cannons are oversized and expressive, units are built as layered parts (legs, body, head, cannon) animated by code (bobbing, stomping, recoil, cannon aiming at its target, head turning) over a small number of base poses. This keeps the 4-direction frame count low while still feeling alive, and the cannon can aim independently of the body for artillery arcs.
- **Terrain:** units stand on tiles of different heights (0 to +5). Each unit is about 2 tiles wide, so billboards must be placed at tile height and the blob shadow must follow the surface.
- **Production:** start with procedurally drawn placeholder sprites (canvas shapes) so the game is playable before art exists; swap in a hand-drawn atlas later.

## Board
- 72 columns (wide) x 48 rows (deep) of small square tiles (36 x 24 before S8b), raised as chunky columns from 0 to +5 steps (hills only, no pits). The fine grid and low steps make gentle, smooth hills (stepped terrain like a toy diorama, with visible cliff sides). Height is shown with darker side faces and a subtle tint per level so it reads at a glance.
- Rows 1-24 belong to Player A, rows 25-48 to Player B (each half is 72 x 24).
- Checker pattern in two soft tones (mint/light-green, sand/cream). Each player's half has a slight tint toward their team colour.
- **Midline:** a shallow river with stepping-stone bridges (decorative; no gameplay effect in MVP) so the split reads clearly. Placement highlight shows only the legal half.
- Edges: raised chunky "toy diorama" border with a cartoon sky backdrop; the board floats above a gradient void.
- Props (trees, rocks, flowers) are billboard sprites placed outside the playable area, or on blocking tiles in later maps. (Visual v2 adds destructible, non-blocking props on the playing area: see `10-visual-v2-handover.md`, Landscape props.)

## Camera
- Perspective camera, orbiting the board centre, default tilt about 50 degrees from horizontal.
- **Setup phase:** locked to the 180 degree arc behind the active player's side (left edge, behind their base, right edge). A player can never view the board from the enemy's end while setting up. Tilt clamped 35-65 degrees, zoom within limits.
- **Battle replay:** the camera swings between **six preset views**: a 3rd-person 45 degree isometric view from each of the **four corners** of the board, and a **neutral side view from the left and from the right**. It starts on a side view. Swings are smooth camera moves. Tilt and zoom can still be adjusted within limits; a key resets to the default view.
- **Controls (laptop):** setup: mouse or trackpad drag to rotate within the arc, Q/E rotate. Replay: Q/E or a horizontal drag swing to the previous/next preset view, keys 1-6 jump to a view, on-screen arrow buttons do the same. Both modes: scroll or +/- to zoom, right-drag, Shift-drag or R/F to tilt, Home resets the view. No touch gestures in the first release.
- Player's own side faces the bottom of the screen by default; rotating never changes game state.
- Sprites are billboards with a soft blob shadow on the tile; selection ring and range preview are flat decals on the ground.

## UI
- Chunky rounded panels, thick outlines matching the sprite style, bright button colours. Font: rounded display face (e.g. Fredoka or Baloo 2).
- **Setup HUD:** top bar (round, both players' supply meters), bottom tray of unit cards to drag onto the board, ready button, timer ring.
- **Unit card:** portrait, name, level pips, cost, three mini stat bars.
- **Hand-over screen:** a full-screen cover between turns ("Pass to Player B", press a key or click to continue) so the next player cannot see the previous player's setup.
- **Battle HUD:** health bars over units (team coloured), floating damage numbers, XP stars flying to the killer, play/pause, speed toggle (1x/2x), restart replay, skip button. **No fog of war is drawn in the replay**: both players see the whole board and every unit.
- **Replay controls (as built in S4):** bottom bar with Restart (Backspace), Play/Pause (Space), Speed 1x/2x (S), Skip to result (Enter) and a scrub bar (click or drag to seek); top scoreboard with living units and an hp bar per side (circle for Orange, diamond for Teal); a result banner once the battle ends. Camera keys stay as above (Q/E, 1-6, R/F, +/-, Home). Landing markers are team-coloured rings of the splash radius whose inner disc fills as the shell nears landing.
- **Layout:** designed for laptop screens (1366 x 768 up to 1920 x 1080) with mouse hover tooltips and keyboard shortcuts for common actions (Ready, rotate, stance cycle, undo placement).
- **Results screen:** round summary, MVP unit, supply income, level-up fanfare.
- Colour-blind support: team marker shapes (circle vs diamond) on unit bases in addition to colour. **As built (S8):** a filled translucent circle or diamond with a bold ring under every unit, the same shape at the left end of its health bar, and next to team names on every screen.

## VFX and audio
- Bullets: bright round shots with short trails; explosions are star bursts, not realistic fire. Hit-stop of 2-3 frames on big hits.
- Music: bouncy ukulele/chiptune loops (calm in setup, driving in battle). SFX: rubbery "boing" movement, cartoony pops and bonks. Everything off by default on first load until a user tap (browser autoplay rules), with a mute toggle.
- **As built (S8):** all sound is synthesised in the browser (no audio files). A speaker button in the top-left corner says "Click to enable sound" until the first click or key press; it then mutes and unmutes (also the M key), and the choice is remembered. Calm loop on the title, hand-over, setup and results screens, driving loop in the battle; jingles for a round win, a draw and a level-up.

## Visual v2 (approved 2026-12-07, not built yet)
Aidan approved a higher-fidelity look: real 3D low-poly unit meshes instead of billboards, two environment themes (Temperate Valley and Golden Hour) with lighting, shadows, sky and props, unit outlines possibly in dark grey instead of navy, and tiny destructible landscape props (houses, trees, rocks) on the playing area drawn as 2D sprites at about half a tank's height, with no gameplay effect. The sections above describe the current build until v2 replaces it. Plan, look and sessions: `10-visual-v2-handover.md`; mock-up: `mockups/visual-v2.html`.
