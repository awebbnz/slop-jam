# 02 - Gameplay

All numbers are **placeholders** for tuning.

## Board and placement
- Grid: 12 x 16 tiles. Each player owns a 12 x 8 half and may place units only there.
- One unit per tile in MVP (large units later may occupy 2x2).
- Facing: all units face the enemy side at start of battle.
- **Terrain:** the board has randomly generated heights from -2 to +3 tiles. It is generated once per match from the match seed and **stays the same every round** (see Terrain below).
- Placement is simultaneous and hidden: each player sees only their own half until both are ready (then the enemy half is revealed).

## Economy: one pool of supply (resupply) points
There is a single supply pool per player. It is the only currency and it is also your life: the match ends when you run out.

- **Starting supply:** 30 (placeholder).
- **Deployment cost (upkeep):** every unit you field in a round costs supply to deploy, every round. Cost = base tier cost (1-5) + level surcharge + XP surcharge (+1 more if the unit is Wrecked, the repair fee). Placeholder: +1 per level above 1, +1 per 100 banked XP. Veterans are powerful but expensive, which is the main brake on snowballing.
- **Deployment cap:** there is a limit on how much supply can be spent on deployment each round (placeholder: 10 + 2 per round, same for both players). You cannot dump your whole pool into one round.
- **Income, not zero-sum:** both players gain supply after every battle. The winner gains more than the loser (placeholder: winner +8, loser +5). Losing still pays, so a comeback is possible.
- **Garage:** your roster persists between rounds and holds a **maximum of 20 units**. Unfielded units wait in the garage and cost nothing. **At most 12 units can be deployed at any time** (in a single round), subject also to the deployment cap. New units are recruited from the tray at their base cost the first time you field them.
- **Upgrades come from the same supply pool** (see `04-progression.md`). Placeholder: upgrades are paid for from supply but do not count against the per-round deployment cap.

## Match structure
- **A round ends when one side has no units left** (or the 90 s cap, see combat rules).
- **The match ends when a player runs out of supply points:** at the start of a setup phase, if their supply is below the cheapest deployment cost they have, they lose.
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
| Artillery | Heaviest damage, long range | 6-9, min range 3 | 30-36 (about 1.5-1.8 s) | radius 1 | High arc, ignores line of sight. Must plant for 10 ticks before firing, cancelled by moving. Lands on the target's tile at the moment of firing. |
| Bombs | Big splash, medium range | 3-6, min range 1 | 20 (1.0 s) | radius 1 | Lobbed, ignores line of sight, can hit units behind cliffs. Can fire while moving slowly. |
| Short-range missiles | Burst damage, close/medium | 3-4 | 10 (0.5 s) | radius 0 (small blast) | Salvo of 3, needs line of sight. Short delay, hard to dodge unless the target is fast or close to cover. |
| Machine gun | Light chip damage | 2-3 | 0-2 (near instant) | none | Direct fire, needs line of sight, rapid and weak. Can fire while moving. Cannot be dodged but deals low damage. |

### Dodging (evade rule)
- Every inbound artillery, bomb or missile shows a **landing marker** on the ground (visible to both players) for its flight time.
- A unit that is not planting or mid-attack will step out of a blast area it is standing in if it can reach a safe tile before the shell lands (movement needed = distance to the nearest safe tile; reaction delay of 4 ticks).
- This makes **speed the defence**: Zippy can dodge nearly everything, Stompy can dodge nothing.
- Units that are planted (artillery) or shielded do not evade.

## Terrain
- Heights range from **-2 to +3 tiles** relative to a flat baseline. Terrain is **asymmetric** and randomly generated from the match seed; it is generated once per match and is identical every round, so players can learn the board.
- **No sheer cliffs:** the generator limits the height difference between any two neighbouring tiles to at most **1 step**. Larger changes become ramps or staircases of several tiles.
- **Always passable:** after generation, a flood fill checks that every tile can be reached from both deployment zones by ground units. If any tile is cut off, ramps are carved until it is connected, and there must be at least one corridor 2 tiles wide crossing the midline. Pits (-2) always have an exit ramp.
- **Fairness checks (asymmetric but not unfair):** the generator rejects and re-rolls (deterministically, from the seed) boards where one half's average height differs from the other's by more than 0.75 steps, or where either half has fewer than 6 high-ground tiles or more than 40% of its tiles at the extremes.
- **High ground** (proposed): +1 range per height step above the target and better line of sight; artillery benefits the most.
- **Line of sight:** a tile two or more steps higher than the tiles between a shooter and target blocks direct-fire weapons (machine guns, missiles). Artillery and bombs arc over it.
- **Slopes:** moving up a step costs extra movement time (placeholder +50% per step), going down is free.
- Terrain is part of the deterministic simulation inputs (the match seed only), so both devices build the same height map.

## Unit roster (MVP, reviewed against the combat philosophy)
Stats: HP, Damage per shot or salvo (DMG), attack interval in ticks (ATK), range in tiles (RNG), move speed in tiles/s (SPD). Costs are base deployment costs (see Economy).

| Unit | Class | Cost | Weapon | HP | DMG | ATK | RNG | SPD | Armour | Role and notes |
|---|---|---|---|---|---|---|---|---|---|---|
| **Zippy** | Scout buggy | 1 | Twin MG | 25 | 3 | 4 | 2 | 3.2 | Light | Fastest unit, dodges almost everything. Dives artillery and bombers. Dies to anything that catches it. |
| **Pip** | Light tank | 1 | MG | 45 | 4 | 5 | 3 | 2.0 | Light | Cheap skirmisher. Bonus damage when grouped with other Pips. |
| **Patch** | Repair mech | 2 | none | 60 | - | - | 3 | 1.4 | Light | Heals lowest-HP ally 4 HP/s. Good at keeping skirmishers alive. |
| **Shelly** | Shield tank | 3 | MG | 110 | 3 | 5 | 3 | 0.9 | Heavy | Shield bubble absorbs 60 damage for allies behind it, and shells landing inside are halved. Counters artillery clumps. |
| **Bruno** | Heavy tank | 3 | Missile salvo | 150 | 3 x 8 | 30 | 4 | 0.8 | Heavy | Frontline tank. Taunts nearby enemies. Strong against skirmishers that get close. |
| **Sparky** | Bomber mech | 3 | Bombs | 70 | 30 | 40 | 5 | 1.2 | Medium | Lobs bombs from medium range. Can fire while walking. Punishes clumps and stationary targets. |
| **Boomer** | Mortar tank | 3 | Artillery | 45 | 70 | 60 | 8 (min 3) | 0.7 | Medium | Long-range artillery. Plants to fire. Fragile and slow, needs protection from fast units. |
| **Stompy** | Walker mech | 5 | Heavy artillery + MG | 260 | 100 | 70 | 9 (min 3), MG 2 | 0.6 | Heavy | Highest damage in the game but slowest and cannot dodge. A big target. The MG deters skirmishers. |

Armour modifiers (placeholder): machine guns +50% vs Light, -50% vs Heavy; missiles +25% vs Heavy; artillery and bombs are full damage against everything. Splash damage falls off to 50% at the edge of the radius.

## Combat rules
Combat is a deterministic fixed-timestep simulation (20 ticks/s).
1. **Targeting:** each unit picks the nearest enemy in range; if none, moves toward the nearest enemy. Zippy prefers artillery and bombers (Boomer, Sparky, Stompy). Bruno's taunt forces nearby enemies to retarget him. Artillery prefers the highest-value clump.
2. **Movement:** units move tile-to-tile along a grid pathfinder (A* on the height grid), blocked by other units; ties broken by unit id. Slope cost applies.
3. **Attacking:** when in range and off cooldown, fire. Projectiles are simulated entities with a flight time. Their landing tile is fixed at the moment of firing, so a target that has moved away is missed. Machine guns are near instant.
4. **Evading:** see the dodge rules above.
5. **Damage:** `DMG x armour modifier x (1 + upgrade bonuses)`, rounded down, minimum 1.
6. **Kills:** the unit landing the final blow gets the kill and pending XP. Pending XP banks after 10 seconds alive, otherwise it is lost (see `04-progression.md`). Assists are dropped for simplicity.
7. **End:** battle ends when one side has no units, or after 90 seconds. On timeout the side with more total remaining HP wins.
8. **Randomness:** only a seeded PRNG (shared seed per round) for shell scatter and spread, so both devices produce identical results.

## Synergy ideas (post-MVP)
Squad bonuses for fielding 3+ of a class, mixed "combo" pairs (Patch next to Bruno boosts heal), terrain tiles (mud slows, hills extend range).
