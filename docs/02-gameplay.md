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
- **Garage:** your roster of units persists between rounds. Unfielded units wait in the garage and cost nothing. New units are recruited from the tray at their base cost the first time you field them.
- Upgrades cost supply too (see `04-progression.md`).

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

## Weapons
Primary weapons are **artillery, bombs and short-range missiles**, with **small machine guns** for light damage.

| Weapon | Role | Trajectory | Notes |
|---|---|---|---|
| Artillery | Long range, splash | High arc, ignores line of sight, min range | Strong from high ground, slow to fire |
| Bombs | Medium range, big splash | Lobbed, lands on a tile | Can hit units behind blocking terrain |
| Short-range missiles | Burst damage | Flat/curved, needs line of sight | Fast and punchy, short range |
| Machine gun | Light chip damage | Direct, needs line of sight | Cheap, rapid fire, good against Light armour |

The current roster below predates this and is a **placeholder** to be re-themed around these weapons (the Tesla mech especially).

## Terrain
- Heights range from **-2 to +3 tiles** relative to a flat baseline, generated from the match seed (smooth noise, then quantised to whole steps).
- It is generated once per match and is identical every round, so players can learn the board and plan around it.
- **High ground** (proposed): +1 range per height step above the target (artillery most of all), and unobstructed line of sight over lower units.
- **Line of sight:** a tile two or more steps higher than the tiles between a shooter and target blocks direct-fire weapons (machine guns, missiles). Artillery and bombs arc over it.
- **Slopes:** moving up a step costs extra movement time (placeholder +50% per step), going down is free. A drop or climb of more than 1 step between neighbouring tiles is impassable for ground units (cliff).
- **Fairness:** to avoid one side getting better ground, generation is mirrored (rotational symmetry) between the two halves (proposal, see open questions).
- Terrain is part of the deterministic simulation inputs (seed only), so both devices build the same height map.

## Unit roster (MVP)
Stats: HP, Damage per shot (DMG), attack interval in ticks (ATK), range in tiles (RNG), move speed in tiles/s (SPD). Armor type matters for damage multipliers.

| Unit | Class | Cost | HP | DMG | ATK | RNG | SPD | Notes |
|---|---|---|---|---|---|---|---|---|
| **Pip** | Light tank | 1 | 40 | 6 | 12 | 3 | 1.5 | Cheap filler, bonus when grouped |
| **Zippy** | Scout buggy | 1 | 25 | 4 | 8 | 2 | 3.0 | Fast flanker, targets back line |
| **Bruno** | Heavy tank | 3 | 150 | 14 | 20 | 3 | 0.8 | Tanky frontline, taunts nearby |
| **Boomer** | Mortar | 3 | 45 | 22 | 36 | 7 | 0.6 | Splash (1 tile), min range 2 |
| **Sparky** | Tesla mech | 3 | 70 | 9 | 16 | 3 | 1.1 | Chain lightning to 2 extra targets |
| **Patch** | Repair mech | 2 | 60 | 0 | - | 3 | 1.2 | Heals lowest-HP ally 4 HP/s |
| **Shelly** | Shield tank | 3 | 110 | 7 | 18 | 2 | 0.9 | Projects a bubble absorbing 60 damage for allies behind it |
| **Stompy** | Walker mech | 5 | 260 | 20 | 24 | 2 | 1.0 | Big and slow, splash melee stomp |

Armor types: *Light* (Pip, Zippy, Patch), *Heavy* (Bruno, Shelly, Stompy), *Machine* (Boomer, Sparky). Damage multipliers: rapid-fire weapons +25% vs Light, big shells +25% vs Heavy, Tesla +25% vs Machine; the opposite pairings -25%. This gives soft rock-paper-scissors so squad composition matters.

## Combat rules
Combat is a deterministic fixed-timestep simulation (20 ticks/s).
1. **Targeting:** each unit picks the nearest enemy in range; if none, moves toward the nearest enemy. Zippy prefers Boomer/Patch. Bruno's taunt forces nearby enemies to retarget him.
2. **Movement:** units move tile-to-tile along a grid pathfinder (A*), blocked by other units; ties broken by unit id.
3. **Attacking:** when in range and off cooldown, fire. Projectiles are simulated entities with travel time; hit-scan is used for Tesla and melee.
4. **Damage:** `DMG x armor multiplier x (1 + upgrade bonuses)`, rounded down, minimum 1.
5. **Kills:** the unit landing the final blow gets the kill and pending XP. Pending XP banks after 10 seconds alive, otherwise it is lost (see `04-progression.md`). Assists are dropped for simplicity.
6. **End:** battle ends when one side has no units, or after 90 seconds. On timeout the side with more total remaining HP wins.
7. **Randomness:** only a seeded PRNG (shared seed per round) for crits and spread, so both devices produce identical results.

## Synergy ideas (post-MVP)
Squad bonuses for fielding 3+ of a class, mixed "combo" pairs (Patch next to Bruno boosts heal), terrain tiles (mud slows, hills extend range).
