# 02 - Gameplay

All numbers are **placeholders** for tuning.

## Board and placement
- Grid: 72 x 48 tiles (72 wide, 48 deep; 36 x 24 before S8b, see `07-open-questions.md`), wide and shallow so the battle spreads out sideways. Tiles are small so hills are smooth; a unit is about 2 tiles wide. Each player owns a 72 x 24 half and may place units only there. The size is set in one place, `src/data/terrain.ts`.
- **Footprint: every unit occupies a 2x2 block of tiles.** Footprints cannot overlap. A unit's position is the corner tile of its block with the lowest x and y; it moves one tile at a time. It stands at the height of the highest tile under it (placeholder).
- All tile-based numbers below (ranges, speeds, splash radii, stance leash, high-ground range and sight bonuses) were doubled when the grid became finer; height-based numbers (steps) were not. When the board grew to 72 x 48 (S8b) they stayed the same, so ranges are now half as large relative to the board.
- Facing: all units face the enemy side at start of battle.
- **Terrain:** the board has randomly generated hills from 0 to +5 steps (no pits). It is generated once per match from the match seed and **stays the same every round** (see Terrain below).
- Placement is taken **in turns and hidden** (hot-seat on one laptop): one player sets up, taps Ready, a hand-over screen covers the board, then the other player sets up. During setup each player sees only their own half; the enemy half is revealed when the battle replay starts. Which player sets up first alternates each round.

## Economy: one pool of supply (resupply) points
There is a single supply pool per player. It is the only currency and it is also your life: the match ends when you run out.

- **Starting supply:** 36 (placeholder; 30 before the S8 tuning pass).
- **Deployment cost (upkeep):** every unit you field in a round costs supply to deploy, every round. Cost = base tier cost (1-5) + level surcharge + XP surcharge (+1 more if the unit is Wrecked, the repair fee). Placeholder: +1 per level above 1, +1 per 100 banked XP. Veterans are powerful but expensive, which is the main brake on snowballing.
- **Deployment cap:** there is a limit on how much supply can be spent on deployment each round (placeholder: 10 + 2 per round, same for both players). You cannot dump your whole pool into one round.
- **Income, not zero-sum:** both players gain supply after every battle. The winner gains more than the loser (placeholder: winner +8, loser +5). Losing still pays, so a comeback is possible.
- **Garage:** your roster persists between rounds and holds a **maximum of 20 units**. Unfielded units wait in the garage and cost nothing. **At most 12 units can be deployed at any time** (in a single round), subject also to the deployment cap. New units are recruited from the tray at their base cost the first time you field them. **The garage starts empty**: the first squad is all recruits. When the garage is full, discard a unit to make room (no refund).
- **Battle damage:** the round loser also loses supply equal to 75% (rounded down; 100% before S8) of the summed base cost of the winner's surviving units (draw: nobody). Supply never goes below 0. Without this, income would always cover a 1-cost recruit and nobody could run out.
- Deployment spending is paid when the battle starts (so the second player cannot read the first player's spend from the supply meter), and a manual Ready needs at least one unit on the board.
- **Upgrades come from the same supply pool** (see `04-progression.md`). Placeholder: upgrades are paid for from supply but do not count against the per-round deployment cap. Like deployment, they are paid when the battle starts (S7).

## Match structure
- **A round ends when one side has no units left** (or, rarely, a draw at the 300 s safety cap, see combat rules).
- **The match ends when a player runs out of supply points:** at the start of a setup phase, if their supply is below the cheapest deployment cost they have (garage units or the cheapest recruit), they lose. Both at once is a draw.
- **Round cap (safety):** the match ends after round 10 at the latest; more supply wins, equal supply is a draw (placeholder).
- Supply falls through deployment spending and rises through income, so it goes up and down based on results and choices.
- A match typically lasts 5-8 rounds (to be tuned).
- The earlier HQ-health model is dropped.

## Fallen units return as Wrecked
Units are not lost permanently. Every unit that died comes back at the start of the next setup phase in the **Wrecked** state:
- +10% damage ("aggressive"), -20% max HP and +15% damage taken ("fragile") - placeholder values
- Keeps only half of the XP it banked **during the battle it died in** (rounded down); XP and levels from earlier rounds are never lost, so a unit never drops a level or loses upgrades
- Returning costs a small **repair fee** of +1 supply on top of the unit's normal deployment cost (placeholder). A unit you cannot or will not pay for stays in the garage and is not fielded that round
- Deaths therefore cost supply, half the battle's XP, and tempo
- A Wrecked unit that survives the next battle loses the status; one that dies again is Wrecked again and halves that battle's XP again
- Wrecked units are visibly dented/smoking and display a small angry-face icon

## Combat philosophy
- **Long range is the most damaging.** Artillery, bombs and missiles deal the biggest hits and splash, but every one of them has a **delayed landing**: the shell or missile is in the air for a visible flight time and hits the spot that was targeted when it was fired.
- **Timing and movement are the skill.** A unit that keeps moving, or that steps out of a marked landing zone in time, takes nothing. Slow, heavy and stationary units get hit.
- **Small, fast units counter long range** by closing the distance and engaging with machine guns at close quarters. They are much weaker in armour, so they die quickly to anything that catches them.
- Result: a rock-paper-scissors triangle of *heavy artillery* beats *slow armour*, *fast skirmishers* beat *artillery*, and *armour with short-range missiles and shields* beat *skirmishers*.

## Weapons
Flight time is in ticks (20 ticks = 1 second). All numbers are placeholders.

| Weapon | Role | Range | Flight time | Splash | Notes |
|---|---|---|---|---|---|
| Artillery | Heaviest damage, long range | 12-18, min range 6 | 30-36 (about 1.5-1.8 s) | radius 2 | High arc, ignores line of sight. Must plant for 10 ticks before firing, cancelled by moving. Lands on the target's tile at the moment of firing. |
| Bombs | Big splash, medium range | 6-12, min range 4 | 20 (1.0 s) | radius 2 | Lobbed, ignores line of sight, can hit units behind cliffs. Can fire while moving slowly. |
| Short-range missiles | Burst damage, close/medium | 6-8, min range 2 | 10 (0.5 s) | radius 1 (small blast) | Salvo of 3, needs line of sight. Short delay, hard to dodge unless the target is fast or close to cover. |
| Machine gun | Light chip damage | 4-6 | 0-2 (near instant) | none | Direct fire, needs line of sight, rapid and weak. Can fire while moving. Cannot be dodged but deals low damage. |
| Melee (Patch's wrench, S8b) | Close self-defence | 3 (touching blocks) | 0 (instant) | none | Direct, needs line of sight, cannot miss, only while standing still. |

### Landing markers (on)
Every inbound artillery, bomb or missile shows a **landing marker** on the ground for its flight time. Markers are **visible to both players**, so battles are readable and dodges feel fair. **The replay draws no fog of war**: both players see the whole board, every unit and every marker. Vision still exists inside the simulation, where it decides what units can target. Vision is live, so if the unit providing it dies, the team loses that sight (and any targets it was providing), but already-fired shells and their markers are unaffected.

### Dodging (evade rule)
- A unit that is not planting or mid-attack will step out of a blast area it is standing in if it can reach a safe tile before the shell lands (movement needed = distance to the nearest safe tile; reaction delay of 8 ticks; 4 before the S8 tuning pass). How eagerly it does this depends on its **stance** (below).
- This makes **speed the defence**: Zippy can dodge nearly everything, Stompy can dodge nothing.
- Units that are planted (artillery) or shielded do not evade.

### Leading shots (accuracy in chunks)
- By default a shell lands on the tile the target occupied **when it was fired**, so a moving target is missed.
- A **Lead** upgrade makes the shell aim partly ahead of the target's current movement. The accuracy rises in chunks, never to perfect: **Lead I** 25%, **Lead II** 50%, **Lead III** 75% of the full predicted offset (placeholder). Even at Lead III the shell is still scattered by the seeded PRNG and can be dodged by a unit that changes direction.
- Prediction assumes the target keeps its current heading and speed, so turning or stopping beats it.

### Minimum range by weapon size
Minimum range scales with the size of the weapon: machine guns none, short-range missiles 2 tiles, bombs 4 tiles, artillery and heavy artillery 6 tiles. A target inside a unit's minimum range can only be answered with its small secondary weapon.

### Friendly fire
**Off.** Splash and projectiles only damage enemy units.

### Stances (set during setup, hidden until reveal)
Each deployed unit is given a stance before the round starts. Stances are part of the placement you commit to and are revealed with it.
- **Aggressive:** advance and engage the nearest or preferred target immediately; accepts incoming fire (only evades when the shell would be lethal or the unit is below 50% HP). Skirmishers dive artillery.
- **Balanced (default):** engage targets in range, otherwise advance steadily; evades landing markers normally.
- **Defensive:** hold near the starting tile (leash of 4 tiles), prefer cover and low ground, evade markers with top priority, and fall back from enemies that get inside their minimum range.
- Artillery and support units usually want Defensive; skirmishers and tanks want Aggressive.

## Terrain
- Heights range from **0 (flat baseline) to +5 (peak)**. There are **no pits**: low ground offered nothing, so terrain is hills only. With the fine grid and the 1-step neighbour rule, slopes are gentle. Terrain is **asymmetric** and randomly generated from the match seed; it is generated once per match and is identical every round, so players can learn the board.
- **No orphans:** every tile shares its height with at least one orthogonal neighbour, so there are no single-tile peaks, holes or steps (a 2x2 unit always has somewhere sensible to stand).
- **No sheer cliffs:** the generator limits the height difference between any two neighbouring tiles (all 8 neighbours, including diagonals) to at most **1 step**. Larger changes become ramps or staircases of several tiles.
- **Always passable:** after generation, a flood fill checks that every tile can be reached from both deployment zones by ground units. If any tile is cut off, ramps are carved until it is connected, and there must be at least one corridor 4 tiles wide crossing the midline.
- **Fairness checks (asymmetric but not unfair):** the generator rejects and re-rolls (deterministically, from the seed) boards where one half's average height differs from the other's by more than 1.5 steps, or where either half has fewer than 24 high-ground tiles (height 3 or more) or more than 40% of its tiles at the top height (+5).
- **High ground affects visibility and range** (not damage):
  - **Range:** +2 range per height step the shooter is above its target, up to +4 (placeholder). Artillery and bombs benefit the most.
  - **Visibility:** sight is the weapon's range plus 2, and each step of height adds +2 sight. Units on low ground cannot see past a rise that is two or more steps higher, while units on high ground see over lower units and terrain.
  - **Shared team vision:** everything any ally can see is visible to the whole team, so artillery and bombers can fire at targets that a spotter (or any other unit) sees. Direct-fire weapons still need their own line of sight to shoot.
  - **No uphill penalty:** shooting at a target above you costs no range.
  - There is no damage bonus for height.
- **Line of sight:** a tile between two units that is two or more steps above **the higher of the two** blocks sight and direct-fire weapons (machine guns, missiles) between them. The rule is symmetric: if A sees B, B sees A. A unit on a hill and a unit below it see each other over anything lower than the hill plus two steps, so a unit at height 4 or 5 is never blocked. Units do not block line of sight. Artillery and bombs arc over terrain.
- **Slopes:** moving up a step costs extra movement time (placeholder +50% per step), going down is free.
- Terrain is part of the deterministic simulation inputs (the match seed only), so the same seed always builds the same height map.
- **Landscape props** (planned, visual v2): small houses, trees and rocks on the board are **decoration only**. They do not block movement, line of sight, placement or targeting, and they are not part of the simulation. Shell blasts and units driving over them turn them to rubble, which lasts for the rest of the match (`10-visual-v2-handover.md`).

## Unit roster (MVP, reviewed against the combat philosophy)
Stats (HP raised 25% in the S8 tuning pass and another 30% in S8b): HP, Damage per shot or salvo (DMG), attack interval in ticks (ATK), range in tiles (RNG), move speed in tiles/s (SPD). Ranges and speeds are in tiles (the same numbers on the 72 x 48 board as on the earlier 36 x 24 one). Costs are base deployment costs (see Economy).

| Unit | Class | Cost | Primary weapon | Secondary (close defence) | HP | DMG | ATK | RNG | SPD | Armour | Role and notes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Zippy** | Scout buggy | 1 | Twin MG | none | 40 | 3 | 4 | 4 | 6.4 | Light (0) | Fastest unit, dodges almost everything. Dives artillery and bombers. Dies to anything that catches it. |
| **Pip** | Light tank | 1 | MG | none | 73 | 4 | 5 | 6 | 4.0 | Light (0) | Cheap skirmisher. Bonus damage when grouped with other Pips. |
| **Patch** | Repair mech | 2 | none | Wrench (melee, S8b) | 98 | 8 | 20 | 6 (heal), 3 (wrench) | 2.8 | Light (0) | Heals lowest-HP ally 4 HP/s. Good at keeping skirmishers alive. Bonks enemies that come within reach but never walks toward them. |
| **Shelly** | Shield tank | 3 | MG | none | 179 | 3 | 5 | 6 | 1.8 | Heavy (2) | Shield bubble absorbs 60 damage for allies behind it, and shells landing inside are halved. Counters artillery clumps. |
| **Bruno** | Heavy tank | 3 | Missile salvo, min range 2 | MG (weak) | 244 | 3 x 8 | 30 | 8 | 1.6 | Heavy (2) | Frontline tank. Taunts nearby enemies. Strong against skirmishers that get close. |
| **Sparky** | Bomber mech | 3 | Bombs, min range 4 | MG (weak) | 114 | 30 | 40 | 10 | 2.4 | Medium (1) | Lobs bombs from medium range. Can fire while walking. Punishes clumps and stationary targets. |
| **Boomer** | Mortar tank | 3 | Artillery, min range 6 | MG (weak) | 73 | 70 | 60 | 16 | 1.4 | Medium (1) | Long-range artillery. Plants to fire. A skirmisher inside min range can only be answered with the weak MG. |
| **Stompy** | Walker mech | 5 | Heavy artillery, min range 6 | MG (weak) | 423 | 100 | 70 | 18 | 1.2 | Super-heavy (3) | Highest damage in the game but slowest and cannot dodge. Inside min range it only has the weak MG. |

Secondary (close-defence) MGs: 3 damage, ATK 6, range 4, usable only against targets inside the primary weapon's minimum range or when the primary is not usable. Nothing a lone 1-cost skirmisher does should kill a 3-5 cost unit.

### Armour (flat reduction per hit)
Each hit has its damage reduced by the target's armour value, with a minimum of 1 damage, so **machine guns always do some damage**. Four armour values: **0** Light, **1** Medium, **2** Heavy, **3** Super-heavy (Stompy). Big shells barely notice it; machine guns, which hit for 3-4, do 1-2 per bullet against Heavy and 1 against Super-heavy. Splash damage falls off to 50% at the edge of the radius.

Worked check (placeholder numbers, 20 ticks per second):
- Zippy fires 5 shots per second at 3 damage. Against Boomer (armour 1) each shot does 2, so 10 DPS and Boomer (73 HP) dies in about 7.3 s.
- Boomer's backup MG fires about 3.3 shots per second at 3 damage, 10 DPS against Zippy (armour 0), so Zippy (40 HP) dies in about 4.0 s. **A lone Zippy loses to a lone Boomer.**
- Against Stompy (armour 3) each Zippy shot still does the minimum 1, so 5 DPS and Stompy (423 HP) would take about 85 s. A lone skirmisher cannot kill it.
- Three or four skirmishers together are a real threat to artillery, which is the intended counterplay, and they cost 3-4 supply against the artillery's 3-5.

## Combat rules
Combat is a deterministic fixed-timestep simulation (20 ticks/s).
1. **Stance and targeting:** each unit follows its setup stance (Aggressive, Balanced, Defensive). Each unit picks the nearest enemy in range; if none, moves toward the nearest enemy. Zippy prefers artillery and bombers (Boomer, Sparky, Stompy). Bruno's taunt forces nearby enemies to retarget him. Artillery prefers the highest-value clump.
2. **Movement:** units move tile-to-tile along a grid pathfinder (A* on the height grid) in eight directions (a diagonal step costs 1.414 tiles), blocked by other units; a unit reserves the block it is stepping into, so footprints never overlap, and it may not cut a corner between two units. Units act in id order, so the lower id wins a contested tile. Slope cost applies. A unit advances on the nearest enemy even when nobody on its team can see it yet, and then walks until it has its own line of sight; it holds position once its target is in range (with line of sight if its weapon needs it).
3. **Attacking:** when in range and off cooldown, fire. Projectiles are simulated entities with a flight time. Their landing tile is fixed at the moment of firing, so a target that has moved away is missed. Machine guns are near instant.
4. **Evading:** see the dodge rules above.
5. **Damage:** `max(1, floor(floor(DMG x dealt%) x taken%) - armour value)` per hit, where dealt% is the attacker's damage multiplier (100% plus its additive bonuses) and taken% is the target's (Wrecked +15%, damage reduction upgrades, splash reduction for splash hits). No friendly fire. Splash falls off to 50% at the radius edge. Damage lands the moment it is dealt but units only die at the end of the tick, so two units can kill each other in the same tick; the kill goes to whoever brought the unit to 0 HP.
6. **Kills:** the unit landing the final blow gets the kill and pending XP. Pending XP banks after 10 seconds alive, otherwise it is lost (see `04-progression.md`). Assists are dropped for simplicity.
7. **End** (S8b): a battle ends when one side has no units left (both at once: a draw). There is no HP tiebreak: a safety cap (placeholder 300 s) only stops a stalemate, and reaching it is a **draw**. Battles aim for about 90 s. To keep stalemates rare, Defensive units are released when the battle goes quiet (see "as built").
8. **Randomness:** only a seeded PRNG (shared seed per round) for shell scatter and spread, so the same inputs always produce the same battle (exact replays, and two-device play can be added later).

### Combat rules as built (S3)
The exact order of resolution is the TICK ORDER comment at the top of `src/sim/sim.ts`. Decisions taken while building it (placeholders where numeric):
- **Positions for shots and blasts** are unit centres in 1/1000 tile, interpolated along a step in progress, so a unit halfway out of a blast is judged where it is. A blast covers a centre strictly inside its radius; splash falls off linearly to 50% at the edge. All hits from a shell, bomb or missile count as splash hits (for splash-damage upgrades); machine-gun hits are direct and cannot miss.
- **Aim:** a shell is aimed at the target's centre at the moment of firing, moved by the Lead offset (0 without the upgrade) and a seeded scatter of up to 0.5 tiles (artillery), 0.4 (bombs) or 0.3 (missiles) on each axis. Flight time grows linearly with distance from the minimum to the maximum in the weapons table.
- **Weapon choice:** the primary weapon, unless the target is inside its minimum range; then the secondary MG (range 4). Patch has no primary and always uses its wrench. Bruno's salvo of 3 missiles is fired in one tick, each shot scattered separately. Each weapon has its own cooldown.
- **Firing on the move:** machine guns yes; bombs yes at half rate (interval doubled); missiles and artillery no. Artillery must stand still for its plant time (10 ticks) first; any step resets it.
- **Evade:** a unit reacts to a landing marker 8 ticks after it is fired (4 before S8, when a Balanced Bruno dodged every artillery shell), and steps toward the cheapest block outside every marked blast it can reach before the earliest landing (searching up to 4 tiles away). A unit with no such block carries on. It will also not step into a marked blast. Units that are planting or planted, inside a live shield bubble, or immobile do not evade. "Mid-attack" was dropped: no attack has a wind-up.
- **Stances:** Aggressive evades only below 50% HP or when one shell alone would kill it. Balanced and Defensive evade the same way. Defensive stays within 4 tiles of its start (it can leave only to evade, then walks back) and steps away from an enemy inside its minimum range. "Prefer cover and low ground" is not implemented yet.
- **End and Defensive release (S8b):** at the safety cap (`COMBAT.maxTicks`, 6000 ticks = 300 s) the battle is a draw, with no HP tiebreak. If no hit has landed on any unit (damage to HP or a shield, from any source) for 20 s (`defensiveReleaseTicks`, 400 ticks, placeholder), every Defensive unit on both sides is released for the rest of the battle and acts as Balanced: no leash, no fall back, no walking home. Firing alone does not reset the clock, so artillery that keeps missing a dodging unit (often an unarmed Patch) cannot stall the battle. Heals do not count. The replay shows "Defensive units advance". Measured over 100 random 12 v 12 battles: 0 draws at the cap (10 when the clock counted shots instead of hits).
- **Targeting:** Bruno's taunt (6 tiles, Bruno must be visible) overrides everything; then Zippy's preference for Boomer, Sparky and Stompy; then artillery (Boomer, Stompy) picks the attackable enemy with the most enemy cost within its splash radius; otherwise the nearest visible enemy. Targets are re-chosen every tick.
- **Shelly's bubble:** covers allies (and Shelly) within 4 tiles. Shell, bomb and missile hits on a covered unit are halved, then the bubble absorbs damage until its 60-point pool is used up; it does not regenerate. The lowest-id Shelly in range covers a unit when bubbles overlap.
- **Patch** heals the most damaged ally (lowest HP share, never itself) within 6 tiles by 2 HP every 10 ticks (4 HP/s), and walks toward the most damaged ally anywhere (or the nearest ally).
- **Patch's wrench (S8b, Aidan):** a melee secondary weapon (`PATCH_WRENCH` in `src/data/units.ts`): 8 damage every 20 ticks against an enemy within 3 tiles (every block touching Patch's), a direct hit like a machine gun (cannot miss, not halved by Shelly's bubble, not dodged by Afterimage), only while standing still. Patch picks a target like any unit, but its movement is unchanged: heal first, never toward an enemy, and with no ally left it holds. Heal and wrench have separate cooldowns. Since every enemy weapon reaches at least 4 tiles, Patch mostly hits units that walk past it (over 100 random 12 v 12 battles it swung in about half of the battles with a Patch: 234 hits, 14 kills). Patch gets no damage upgrades.
- **Kills and XP:** the kill counts even if the killer dies in the same tick, but pending XP is only given to a killer that is still alive. Survivors bank all pending XP when the battle ends.

### Upgrade rules as built (S6)
Upgrades are effects on a unit in the battle input: stat changes, plus hooks for the ones that add a mechanic. The table with every number is `src/data/upgrades.ts`; the hook code is `src/sim/upgrades/`. Decisions taken while building them (all placeholders):
- **Percentages add up.** +15% damage, Hot Rounds +25% and Wrecked +10% make +50%, never multiplied.
- **Common:** +20% HP, +15% damage, machine-gun bullets +1 damage instead (Bigger Guns, S8; not offered to Patch), +0.6 tiles/s, +2 range (and +2 sight, so the unit can see what it can reach; heal range for Patch), 10% less damage taken, Quick Reflexes (reaction delay halved, 8 to 4 ticks), Tough Plating (15% less splash damage).
- **Lead** is one upgrade with three ranks (25 / 50 / 75%).
- **Spotter:** +2 range whenever the shooter stands above its target, on top of the normal high-ground bonus and its cap.
- **Wide Blast / Big Bang:** +1 tile of splash radius (2 to 3).
- **Cluster Shot:** each shell becomes 3 shells at 45% damage and 75% radius, landing on a triangle 0.9 tiles around the aim point (turned by a seeded quarter turn). About the same damage at the centre, a wider area, worse against armour. Each has its own landing marker.
- **Barrage:** every 3rd shell is followed by 2 more on the same spot, 8 and 16 ticks later, at 50% damage (about +33% damage against a target that stands still). The marker stays until the last one lands.
- **Delayed Fuse:** a bomb explodes again on the same spot 20 ticks later at 50% damage, with a landing marker for the second blast.
- **Sticky Bomb:** every unit a bomb damages moves 40% slower for 2 s (refreshed by another hit, not stacked).
- **Run and Gun:** bombs fired mid-step reload at the normal rate.
- **Homing:** while its target is mid-step, a missile's landing point moves up to 0.08 tiles per tick toward the target (0.8 tiles over a full flight). The marker moves with it.
- **Reactive Armour:** once per battle, when a hit leaves Bruno below 30% HP (and alive), every enemy within 3 tiles takes 25 damage (before armour).
- **Hot Rounds / Armour Piercing** change machine-gun hits only (on Stompy that is the backup gun). Armour Piercing halves the armour, rounding what is left up (3 to 2, 2 to 1, 1 to 1), and a machine-gun bullet with it always does at least 2 damage instead of 1, so it is worth having on every gun (Zippy against Stompy: 1 to 2).
- **Squad Spirit:** +10% damage per other living Pip within 3 tiles (block corners, king-move distance), up to 4.
- **Hit and Run:** below 30% HP Zippy drives back to its starting block and holds there, still shooting at anything in range. If healed above 30% it attacks again.
- **Thick Bubble:** shield pool 60 to 100. **Group Hug:** two different allies per heal pulse. **Repair Bot:** 3 HP per pulse instead of 2.
- **Earthquake:** every 200 ticks (first at 10 s) every enemy within 6 tiles of Stompy cannot move, fire or heal for 20 ticks.
- **Afterimage:** the first shell, bomb or missile aimed at this Zippy that would damage it does nothing. Splash from a shell aimed at someone else still hurts, and so do the other missiles of the same salvo.
- **Guard rails:** Faster Shells, Run and Gun and Homing exclude each other; Lead and Homing exclude each other; Cluster Shot and Barrage exclude each other. Each upgrade lists the unit types that can own it. A battle input that breaks either rule is rejected.
- **Rare upgrades for the other five units** (added after the S6 review, placeholders):
  - **Pip, Killing Spree:** each kill gives +20% damage for the rest of the battle, up to 3 kills.
  - **Patch, Emergency Repair:** every 200 ticks (first at 10 s) every ally within 6 tiles is healed 15 HP, on top of the normal heal.
  - **Shelly, Recharge:** every 100 ticks the bubble regains 20 shield, up to its full pool, even from empty.
  - **Bruno, Iron Will:** while below 50% HP (before the hit) Bruno takes 30% less damage.
  - **Sparky, Mega Bomb:** every 3rd bomb deals double damage with +1 tile of splash radius. With Delayed Fuse the second blast of a mega bomb is half of the doubled damage.
- **Cluster Shot and Barrage exclude each other** (decided by Aidan): a cluster leaves Barrage nothing to follow up, so a Boomer takes one or the other. Stompy has no Barrage, so nothing changes for it.
- **Stacking order:** a unit's upgrades act in the order of the upgrade table.

## Synergy ideas (post-MVP)
Squad bonuses for fielding 3+ of a class, mixed "combo" pairs (Patch next to Bruno boosts heal), terrain tiles (mud slows, hills extend range).
