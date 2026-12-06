# 02 - Gameplay

All numbers are **placeholders** for tuning.

## Board and placement
- Grid: 12 x 16 tiles. Each player owns a 12 x 8 half and may place units only there.
- One unit per tile in MVP (large units later may occupy 2x2).
- Facing: all units face the enemy side at start of battle.
- Placement is simultaneous and hidden: each player sees only their own half until both are ready (then the enemy half is revealed).

## Economy
- **Supply** is both the currency and your life total (see Match structure). Draft: start with 30 supply; no flat per-round income, it only moves through round results and spending.
- Units cost 1-5 supply by tier. Unspent supply carries over (cap 10 banked).
- Units already on the board are free to keep. Selling refunds 100% during the same setup phase, 70% afterwards.
- Upgrades cost supply too (see `04-progression.md`), so the core tension is *more bodies vs. better bodies*.

## Match structure (revised: supply points replace HQ health)
- **A round ends when one side has no units left** (or the 90 s cap, see combat rules).
- **The match ends when one player runs out of supply points** (they can no longer resupply, i.e. return units to the field).
- Supply points go up and down with results: the round winner gains supply and the loser loses supply (amounts are a draft, see below).
- Supply is spent to return Wrecked units to the field (repair fee) and, in the draft model, to buy new units and upgrades.
- A match typically lasts 5-8 rounds (to be tuned).

### Draft supply swing (placeholder, open question 1-3 in `07-open-questions.md`)
- Swing = total cost of the winner's surviving units, minimum 2.
- Winner gains the swing; loser loses the swing. A draw (both wiped) swings nothing.
- Hitting 0 supply after a round ends the match.
- The earlier HQ-health model (20 HP, damage = survivor cost) is dropped; its formula is reused here only as the swing size.

## Fallen units return as Wrecked
Units are not lost permanently. Every unit that died comes back at the start of the next setup phase in the **Wrecked** state:
- +10% damage ("aggressive"), -20% max HP and +15% damage taken ("fragile") - placeholder values
- Keeps only half of the XP it banked **during the battle it died in** (rounded down); XP and levels from earlier rounds are never lost, so a unit never drops a level or loses upgrades
- Returning costs a small **repair fee** of 1 supply per unit (placeholder, flat regardless of tier). A unit you cannot or will not pay for stays in the garage and is not fielded that round
- Deaths therefore cost supply, half the battle's XP, and tempo
- A Wrecked unit that survives the next battle loses the status; one that dies again is Wrecked again and halves that battle's XP again
- Wrecked units are visibly dented/smoking and display a small angry-face icon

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
