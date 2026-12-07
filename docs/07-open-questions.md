# 07 - Open Questions

## Decided
- **Fallen units return** each round as Wrecked: slightly more damage, more fragile, half the XP they banked in that battle; levels and earlier XP are never lost. Wrecked lasts until the unit survives a battle. (`02-gameplay.md`)
- **Repair fee:** a Wrecked unit costs a little extra to deploy (draft +1).
- **XP banking:** kill XP is pending for 10 s; dying earlier loses it; pending XP banks at battle end if the killer is alive. (`04-progression.md`)
- **Round win condition:** a round ends when one side has no units left (a safety cap, 300 s since S8b, ends a stalled battle in a draw).
- **One supply pool**, not zero-sum: both players earn income each round, the winner more than the loser. Upgrades are paid from the same pool.
- **Deployment cap** per round, and **veteran upkeep** (cost rises with level and XP).
- **Garage:** 20 units total, at most 12 deployed at a time.
- **Match end:** a player who runs out of supply points loses. HQ health is removed.
- **Terrain:** random, **asymmetric**, hills only, heights 0 to +5 (no pits), same every round of a match; generated to avoid sheer cliffs (neighbours differ by at most 1 step) and to guarantee everything is passable.
- **Combat philosophy:** long range is the most damaging but has delayed landing; movement and timing avoid it; small fast units close in with machine guns but have weak armour.
- **Weapons:** artillery, bombs, short-range missiles, small machine guns.
- **Art direction:** cute, chunky, animated, with oversized legs, heads and cannons; not realistic.
- **1v1 only, multiplayer only, no bot.**
- **Hot-seat on one laptop first:** each player takes their setup turn, a hand-over screen hides the board between turns, and both watch the battle as a replay together. Two-device WebRTC play is deferred until after the first release.
- **Laptop first:** design for larger screens, mouse or trackpad and keyboard. Phones and touch are not targets for the first release.
- **Camera:** setup is locked to the 180 degree arc behind the active player's side; the battle replay swings between six preset views (45 degree isometric views from the four corners, neutral left and right side views). Sprites use 4 directions (3 unique frames, mirrored) for MVP.
- **No fog of war in the replay:** both players see the whole board. Vision still exists in the sim for targeting.
- **Setup order** alternates each round.
- **Unit footprint:** 2x2 tiles; all tile-based numbers (ranges, speeds, splash, leash, high-ground bonuses) doubled for the finer grid.
- **No 1x1 orphan tiles** in terrain (no single-tile peaks, holes or steps).
- **Board:** 36 wide x 24 deep tiles (small tiles for smooth hills), halves of 36 x 12 (superseded in S8b: 72 x 48, halves of 72 x 24, see below). **No pits:** terrain is hills from 0 (flat) to +5 (peak).
- **Determinism:** **Whole numbers only in the simulation.** Every value in sim state is an integer: positions as tile coordinates plus integer sub-tile progress (1/1000 tile), HP and damage as integers, percentages and multipliers as integer basis points (10000 = 100%), times in ticks. Distances use grid metrics or an integer square root, never `Math.sqrt`. Division rounds down explicitly (`Math.floor` or `| 0` on safe ranges). No `Math.random`, no trig or other transcendental functions, no floats in anything that is hashed. Floats are fine in `src/render/` and `src/ui/`.

- **Line of sight is symmetric:** a tile blocks when it is two or more steps above the higher of the two units (S2). Units do not block sight.
- **Movement is eight-directional** on the tile grid, one tile per step, with the destination block reserved when the step starts (S2).
- **Units advance without vision:** a unit walks toward the nearest enemy even if its team cannot see it; vision only limits what can be targeted (S2).
- **Deaths resolve at the end of a tick,** so mutual kills are possible; incoming-damage modifiers apply before armour (S2).
- **Combat rules (S3):** see `02-gameplay.md` "Combat rules as built (S3)": shots and blasts use interpolated unit centres; secondary MG only inside the primary's minimum range; bombs fire on the move at half rate; shield bubble halves shells and absorbs a 60-point pool without regenerating; Balanced and Defensive evade alike; "mid-attack" dropped from the evade rule.

- **Stances** (Aggressive / Balanced / Defensive) are set per unit during setup and revealed with the placement. No stance-based target priority.
- **Leading shots** are an upgrade only, bought in ranks (25% / 50% / 75%), never perfect. Each rank costs double the previous (2 / 4 / 8).
- **Minimum range** scales with weapon size: MG none, missiles 2, bombs 4, artillery 6 (fine grid).
- **High ground** affects range and visibility, not damage.
- **Roster:** the current 8 units are kept.
- **Shared team vision:** artillery can fire at what any ally sees. **No uphill range penalty.**
- **Lead ranks:** 25% / 50% / 75%.
- **Armour values:** 0 / 1 / 2 / 3 (flat per hit, minimum 1 damage so machine guns always do some).
- **Skirmishers** cannot kill a 3-5 cost unit alone: flat armour makes their guns useless against heavies, and big units have weak backup MGs for when skirmishers get inside their minimum range.
- **Friendly fire:** off.
- **Landing markers:** on, visible to both players. Vision is live in the sim (lost when the spotter dies), but fired shells keep their markers.

Decided at the start of S5 (2026-12-07):
- **Loss trigger (12):** you lose at the start of your setup if your supply is below the cheapest deployment cost you have (garage units, or the cheapest recruit).
- **Battle damage and round cap (new):** with income added before the loss check and 1-cost recruits, supply could never run out, so: the round loser also loses supply equal to the summed base cost of the winner's surviving units (draws: nobody), supply floors at 0, and a 10-round safety cap ends the match (more supply wins, equal is a draw). Numbers in `src/data/economy.ts`.
- **Level-up offers (14):** saved until the next level-up (S7).
- **Garage full (15):** discard a garage unit to make room, no refund.
- **Starting roster (new):** garages start empty; every unit is recruited from the tray at base cost the first time it is fielded, then stays in the garage.
- **Placement controls (23):** click a tray or garage card, then click a tile; click a placed unit to select it (move, stance, remove). Keys: Enter Ready, T cycle stance, Z undo, Delete/X remove, Esc cancel. Drag-to-place is an extra for later.
- **Setup timer (new):** optional, off by default; the title screen offers Off / 60 s / 90 s, and expiry auto-Readies.
- **Results MVP (new):** most kills, then most damage dealt, then survived, then lowest unit id, over both sides.
- **Hosting (28) and reload (29):** GitHub Pages (deploy in S8); the match is saved to `localStorage` after every change, and a reload during a setup resumes at that player's hand-over cover with their placements kept.

Decided during S6 (2026-12-07) by the director and **confirmed by Aidan the same day** ("keep all the design decisions in"); the numbers are still placeholders for tuning (details in `02-gameplay.md` "Upgrade rules as built (S6)"):
- **Upgrade numbers and shapes** the design left open: Cluster Shot (3 x 45% damage, 75% radius), Barrage (2 follow-ups at 50%, every attack), Delayed Fuse (second blast at 50%), Sticky Bomb (-40% speed for 2 s), Homing (0.08 tiles per tick), Reactive Armour (25 damage within 3 tiles, once), Squad Spirit (within 3 tiles, up to 4 Pips), Earthquake (6 tiles), Spotter (+2 whenever above the target).
- **Hit and Run** retreats to the unit's starting block.
- **Afterimage** cancels the first aimed shell that would actually hit, not the first one fired.
- **"+2 range" and "+1 splash radius"** in `04-progression.md` are used as written (not doubled for the fine grid).
- **Which units get which upgrades:** common ones for every unit (damage not for Patch); machine-gun upgrades for Zippy, Pip, Shelly and Stompy's backup gun, as listed in `04-progression.md` (not for the backup guns of Bruno, Sparky and Boomer).
- **Every unit has a rare upgrade (Aidan, 2026-12-07):** added Killing Spree (Pip), Emergency Repair (Patch), Recharge (Shelly), Iron Will (Bruno) and Mega Bomb (Sparky). The designs and numbers are the director's placeholders.
- **Cluster Shot and Barrage are mutually exclusive (Aidan, 2026-12-07).**
- **Armour Piercing (Aidan, 2026-12-07):** besides halving armour, a machine-gun bullet with it does at least 2 damage instead of 1. Chosen over ignoring armour completely, a flat +1, damage in tenths, or not offering it to Zippy.
- **Barrage (Aidan, 2026-12-07):** only every 3rd attack is a barrage (two follow-ups at 50%). Chosen over weaker or fewer follow-ups, a longer reload, scattered follow-ups, or a higher price.

Decided during S7 (2026-12-07) by the director and **confirmed by Aidan at the start of S8** (placeholders; details in `04-progression.md` "As built (S7)"):
- **No Upgrade phase:** offers are bought inside each player's own setup turn.
- **Upgrades are paid when the battle starts**, like deployment, so the opponent cannot read a purchase from the supply meter; a purchase can be undone until Ready.
- **Offer draw:** up to 3 different upgrades, uniformly at random from what the unit may buy at its new level (rare ones can appear from level 3, not guaranteed), seeded by round, unit and level. A two-level jump in one battle gives one offer, for the new level. One purchase per offer.
- **Who can buy:** any garage unit with an offer, fielded or not, Wrecked or not.
- **Upgrades do not raise upkeep:** deployment cost still depends on level and XP only.
- **Titles by career kills:** 3 *the Brave*, 5 *the Slayer*, 10 *the Legend*.

Decided at the start of S8 (2026-12-07, Aidan) for the tuning pass; the numbers are still placeholders for playtesting:
- **Bruno dodging artillery (combat model 3):** the evade reaction delay goes from 4 to 8 ticks for every unit (`COMBAT.evadeDelayTicks`). Chosen over shorter artillery flight, a bigger artillery splash, or accepting it.
- **Battle length (combat model 4):** +25% HP for every unit (rounded half up). Chosen over -20% damage or leaving it.
- **Bigger Guns on machine guns (combat model 5):** machine-gun bullets get a flat +1 damage instead of +15%; other weapons keep +15%. Chosen over +25%, not offering it to Zippy and Pip, or leaving it.
- **Match length (S5 finding):** battle damage 75% of the winner's survivors' base cost (was 100%) and starting supply 36 (was 30). Chosen over 50% battle damage alone, more starting supply alone, or leaving it.

Decided after S8 (2026-12-07, Aidan), to build in **S8b** (`09-implementation-plan.md`):
- **Bigger board:** 72 x 48 tiles (each half 72 x 24), double each side, with units still 2x2 tiles and the same size on screen relative to a tile. Chosen over doubling the area (about 50 x 34). Reason: with up to 24 units the 36 x 24 board is crowded and battles resolve too fast.
- **Battle pacing target:** battles should resolve around **90 s** (median); that is the signal that the balance is right.
- **No HP tiebreak:** a battle is decided by elimination. A long safety cap stays only so a stalemate cannot run forever (placeholder 300 s); reaching it is a **draw** (Aidan said "remove the tiebreak"; the draw-at-safety-cap reading is the director's, to confirm). Stalemates should be made rare by unit behaviour, not by the cap.
- **Defensive release (S8b, director's design; trigger chosen by Aidan during S8b):** once **no hit has landed** on any unit for 20 s (placeholder), every Defensive unit acts as Balanced for the rest of the battle (no leash, no fall back). One battle-wide switch, never undone; the replay shows "Defensive units advance". The first version counted shots fired instead of hits; artillery that kept missing a dodging unit (often an unarmed Patch) then held the release off and 10-14 of 100 battles ended at the safety cap. Counting hits brought that to 0-2 per 100. Chosen over keeping "no shot fired" or a shorter delay. Still to confirm: the draw-at-safety-cap reading above.

Decided during S8b (2026-12-07, Aidan):
- **Patch melee:** Patch gets a light melee wrench (8 damage every 20 ticks, reach 3 tiles) as its secondary weapon. Behaviour: heal first, never chase (it hits only enemies within reach and holds when alone). Chosen over "fight when alone" and "fighter that also heals", and over medium (15) or heavy (30) hits.
- **Battle length:** +30% HP for every unit (rounded half up; on top of S8's +25%). Measured over 100 random scripted battles: median 75 s for 12 v 12 (68 s before), 74 s with upgrades, 66 s for 4-8 a side. HP has diminishing returns (+40% gave 77 s). Chosen over +40%, measuring with deeper setups first, or also lowering damage. Scripted squads start anywhere in their half (often at the midline), so real setups placed further back should run longer; check in playtesting.

Decided during S9 (2026-12-07, director; for Aidan to confirm):
- **Compact pairing codes** instead of a compressed SDP: 95-111 characters, one small QR each way; the host's QR is a join link (`05-networking.md`).
- **Ready is final** and is the commit; there is no unready (as in hot-seat).
- **One `result` per round** with checkpoint hashes and a state hash, instead of a hash every 100 ticks during playback.
- **Host-authoritative desync fallback:** if the state hashes differ, the guest adopts the host's resolved state, and the chip says so.
- **No 60 s forfeit** after a dropped connection: "Pair again" or "Leave match" (hand pairing cannot enforce a deadline).
- **Unit ids:** side A odd, side B even, because both recruit at the same time.
- **No hand-over screen** in two-device mode; setups are simultaneous.
- **Render-only fields** of the match state (visual v2's `propsDestroyed`) are left out of the state hash and of `sync`.

## Before we build
Needed to start the first milestones (M0 board and camera, M1 deterministic sim):
1. **Board size and unit footprint** (19, 20): the sim grid dimensions and one-tile-per-unit rule.
2. **Determinism approach** (27): settled, whole numbers only (see Decided).
3. **Art approach for the prototype** (24): procedural layered placeholders vs real sprites.
4. **Combat length cap** (21).

Needed before M2 (setup loop):
5. **Economy structure** (12, 14, 15): loss trigger, level-up offer saving, garage-full behaviour. Numbers (8-11, 13) can wait for playtesting.
6. **Terrain** (16-18): midline, fairness re-rolls, halves.
7. **Placement controls** (23): mouse and keyboard.
8. **Hosting** (28) and **reload survival** (29).

Risk spikes worth doing first: cross-browser determinism of the sim; frame rate with 24 animated units on terrain on a laptop with integrated graphics.

## To check on the combat model
1. **Armour tiers:** confirmed (Light 0, Medium 1, Heavy 2, Stompy 3). Settled.
2. **High-ground numbers: confirmed (settled).** Original question:** +1 range per step up to +2, and +1 sight per step. Are those about right?
3. **Bruno dodges artillery (S3 finding; decided in S8: evade delay 8 ticks, see Decided):** at 1.6 tiles/s Bruno can just step 2 tiles out of an artillery blast in the ~28 ticks it has after reacting, so in a 1 v 1 a Stompy or Boomer never hits a Balanced Bruno and loses (an Aggressive Bruno does get hit). This works against "heavy artillery beats slow armour". Options: shorter artillery flight time, a bigger splash radius, a longer reaction delay, slower Bruno, or accept it (Lead upgrades and mixed squads change it).
4. **Battle length (S3 finding; decided in S8: +25% HP, see Decided):** over 100 scripted 12 v 12 battles (random placement, `npm run battle:stats`) the median is about 30 s, a tenth end before 19 s, and a tenth hit the 90 s cap. The 30-60 s target is met by about 40%; most of the rest are shorter. Revisit with real placements in S5.

5. **+15% damage does nothing for a lone Zippy or Pip (S6 finding; decided in S8: +1 for machine guns, see Decided):** 3 and 4 damage round back down. It only helps together with another bonus (Hot Rounds, Squad Spirit, Wrecked, Killing Spree). Options: +1 damage for machine guns instead, a bigger percentage, tracking small-gun damage in tenths, or not offering it to them.

## To settle on the economy numbers
8. **Income amounts:** draft is winner +8, loser +5.
9. **Deployment cap:** draft is 10 + 2 per round.
10. **Upkeep scaling:** draft is +1 per level above 1 and +1 per 100 banked XP.
11. **Starting supply:** draft is 36 (30 before S8).
12. **Loss trigger:** decided in S5, see Decided.
13. **Upgrade prices:** draft is 2 common, 3 class, 4 rare. Upgrades do not count against the deployment cap (as built in S7).
14. **Level-up offers:** decided in S5 (saved until the next level-up); built in S7.
15. **Garage full:** decided in S5 (discard, no refund).

## To settle on terrain
16. **Asymmetric fairness:** the generator re-rolls boards that are too uneven (height averages, high-ground count). Are those the right checks, and should players be able to re-roll or vote on the board before the match?
17. **Midline:** is the river still a feature, or does terrain (water, ridges) replace it?
18. **Do the two halves have the same size and height range?**

## Gameplay (still open)
19. Board size and shape: 36 wide x 24 deep tiles until S8b, then 72 x 48 (decided after S8, see Decided).
19a. Rescale for the finer grid: settled. Units occupy 2x2 tiles; all tile-based numbers doubled.
20. Unit footprint: one tile each, or 2x2 for the biggest units?
21. Combat length: decided after S8: target median about 90 s, no HP tiebreak, long safety cap ending in a draw (S8b).

## Player experience
22. Hidden placement: settled for hot-seat (hand-over screen). Commit-reveal only matters for the deferred two-device mode.
23. Placement controls: decided in S5 (see Decided).

## Art and audio
24. Art production: hand-drawn atlas, AI-assisted, or procedural layered parts for a long time?
25. Faces on units: every unit, or only mechs?

## Technical
26. Pairing UX: built in S9 as a double QR scan (or copy and paste) with no server; whether that is acceptable needs Aidan's real-device test (see "Decided during S9").
27. Determinism: settled, whole numbers only in the sim.
28. Hosting: decided in S5 (GitHub Pages).
29. Reload survival: decided in S5 (`localStorage` after every phase).

## Naming
30. Final game title and unit names/personalities.
