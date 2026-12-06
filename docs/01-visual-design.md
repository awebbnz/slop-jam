# 01 - Visual Design

## Style summary
Chibi vehicles with oversized turrets and wheels, thick dark outlines, flat colour with one soft shade tone and one highlight, no gradients or textures. Faces are optional but encouraged: a small expressive "eye" or visor on each unit makes them characters.

## Sprites
- **Outline:** 3 px deep navy (`#1d2342`), never pure black. Thicker on the silhouette than on interior detail.
- **Shading:** 3 tones per colour (base, shade, highlight), cel style.
- **Proportions:** roughly 1 tile wide, squat and round. Silhouettes must differ by shape first, colour second (accessibility).
- **Team colours:** Team A *Sunny Orange* `#ff8a3d`, Team B *Aqua Teal* `#2fc4c4`. Team colour appears on the hull and a flag/antenna so units are readable from any angle.
- **Facing:** the displayed frame is chosen from `(unit heading - camera yaw)`. MVP uses 4 directions (back, front, side, mirrored for left/right) = 3 unique frames per unit. Note that the camera arc limit does not remove the need for front and back views: units move in every direction during battle, so relative headings still cover 360 degrees. 8 directions (5 unique frames mirrored) is a later upgrade.
- **Animation:** idle bob (2 frames), move (wheel/tread squash, 2-4 frames), fire (recoil 2 frames), hit flash (white tint), destroy (puff of stars and a spinning cap). Squash and stretch on everything.
- **Production:** start with procedurally drawn placeholder sprites (canvas shapes) so the game is playable before art exists; swap in a hand-drawn atlas later.

## Board
- 12 columns x 16 rows of square tiles. Rows 1-8 belong to Player A, rows 9-16 to Player B.
- Checker pattern in two soft tones (mint/light-green, sand/cream). Each player's half has a slight tint toward their team colour.
- **Midline:** a shallow river with stepping-stone bridges (decorative; no gameplay effect in MVP) so the split reads clearly. Placement highlight shows only the legal half.
- Edges: raised chunky "toy diorama" border with a cartoon sky backdrop; the board floats above a gradient void.
- Props (trees, rocks, flowers) are billboard sprites placed outside the playable area, or on blocking tiles in later maps.

## Camera
- Perspective camera, orbiting the board centre, default tilt about 50 degrees from horizontal.
- **Locked to the 180 degree arc behind your own side** (left edge, behind your base, right edge). You can never view the board from the enemy's end. Rotation: drag (mouse) or two-finger twist (touch), clamped to that arc. Tilt clamped 35-65 degrees. Pinch/scroll to zoom within limits.
- Player's own side faces the bottom of the screen by default; rotating never changes game state.
- Sprites are billboards with a soft blob shadow on the tile; selection ring and range preview are flat decals on the ground.

## UI
- Chunky rounded panels, thick outlines matching the sprite style, bright button colours. Font: rounded display face (e.g. Fredoka or Baloo 2).
- **Setup HUD:** top bar (round, both players' supply meters), bottom tray of unit cards to drag onto the board, ready button, timer ring.
- **Unit card:** portrait, name, level pips, cost, three mini stat bars.
- **Battle HUD:** health bars over units (team coloured), floating damage numbers, XP stars flying to the killer, speed toggle (1x/2x), skip button.
- **Results screen:** round summary, MVP unit, supply swing, level-up fanfare.
- Colour-blind support: team marker shapes (circle vs diamond) on unit bases in addition to colour.

## VFX and audio
- Bullets: bright round shots with short trails; explosions are star bursts, not realistic fire. Hit-stop of 2-3 frames on big hits.
- Music: bouncy ukulele/chiptune loops (calm in setup, driving in battle). SFX: rubbery "boing" movement, cartoony pops and bonks. Everything off by default on first load until a user tap (browser autoplay rules), with a mute toggle.
