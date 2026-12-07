# 04 - Unit Progression

Units are heroes: each has a name, an XP bar, a level (1-3 in MVP), and a set of chosen upgrades that persist for as long as the unit is in your garage.

## XP
- Kill: XP equal to the victim's cost x 10 (e.g. Stompy kill = 50).
- **Banking:** XP from a kill is *pending* and banks after the killer survives 10 seconds (200 ticks) after that kill. If the killer dies before then, that pending XP is lost. Each kill has its own 10 s timer. Pending XP still banks at the end of a battle if the unit is alive.
- No assist XP and no survival bonus: banking replaces them.
- When a unit dies it returns Wrecked next round and keeps only half of the XP it banked in that battle. XP and levels from earlier rounds are permanent (see `02-gameplay.md`).
- Thresholds (placeholder): Level 2 at 40 XP, Level 3 at 120 XP.
- Level-ups apply at the end of the round, never mid-battle (keeps combat simple and deterministic).
- Fast units are the best at **banking** XP (they can survive 10 s after a kill by dodging), long-range units are the best at **getting kills** safely. Skirmishers diving artillery are high risk, high reward.

## Upgrades (paid from the same supply pool)
Every upgrade costs supply from your single pool. Reaching a level-up **unlocks an offer of 3 random cards** drawn from the unit's own pool (common to all units, class-specific, and rare). You may buy one at the offer price or save it for a later round; an unbought offer stays available until the next level-up replaces it.

Placeholder prices: common 2, class 3, rare 4 (level 3 only). Upgrades do not count against the per-round deployment cap but do compete for the same supply as deployment and repair fees.

**As built (S7), how offers and buying work:**
- A unit that levels up at the end of a round gets an **offer** of up to 3 different upgrades, drawn from the upgrades it can buy at its new level (its kind, the level, guard rails and highest ranks are respected; rare ones can appear from level 3). The draw is seeded from the round, the unit and the level, so a saved match always offers the same cards.
- The offer is shown in the owner's **own setup turn** (a badge on the garage card; select the unit to open its upgrade panel). Buy **one** card, or save the offer for a later round. It stays until it is used or the unit's next level-up replaces it. A unit that gains two levels in one battle gets one offer, for its new level.
- Any garage unit with an offer can buy, fielded this round or not, Wrecked or not. New recruits are level 1 and have none.
- **Paid when the battle starts**, like deployment, so the other player cannot read a purchase off the supply meter. Until then it can be undone for a full refund. Upgrades compete for supply with deployment but are not counted against the deployment cap.
- The upgrade is part of the unit's next battle input (after Wrecked) and is kept for the rest of the match. Upgrades do not change a unit's deployment cost (upkeep scales with level and XP only).

**As built (S6):** every upgrade below works in the simulation. The exact numbers and the choices made where this list is vague are in `02-gameplay.md` "Upgrade rules as built (S6)" and `src/data/upgrades.ts`.

### Common (all units)
- +20% HP, +15% damage (machine-gun bullets +1 damage instead, S8), +0.6 move speed, +2 range, 10% damage reduction.
- *Quick Reflexes*: halves the evade reaction delay (helps dodging).
- *Tough Plating*: -15% splash damage taken.

### Class and weapon upgrades (reviewed against the new weapons)
- **Lead (artillery, bombs, missiles):** *Lead I / II / III* raise predictive aim to 25% / 50% / 75% of a moving target's offset. Never perfect, bought in ranks, and still scattered. **Each rank costs double the previous one:** Lead I 2, Lead II 4, Lead III 8 supply (placeholder). Mutually exclusive with Homing on one unit.
- **Artillery (Boomer, Stompy):** *Faster Shells* (-20% flight time, harder to dodge), *Wide Blast* (+1 splash radius), *Quick Plant* (-50% plant time), *Spotter* (+2 range on high ground), *Cluster Shot* (shell splits into 3 small ones).
- **Bombs (Sparky):** *Big Bang* (+1 splash radius), *Run and Gun* (full fire rate while moving), *Delayed Fuse* (bomb lingers 1 s and re-explodes), *Sticky Bomb* (target is slowed).
- **Missiles (Bruno):** *Extra Missile* (+1 per salvo), *Homing* (missiles bend slightly toward a moving target), *Loud Horn* (taunt range +2), *Reactive Armour* (shock-wave when HP drops below 30%).
- **Machine gun (Zippy, Pip, Shelly, Stompy backup):** *Hot Rounds* (+25% damage), *Armour Piercing* (halves the penalty vs Heavy, and at least 2 damage per bullet), *Squad Spirit* (Pip: +10% damage per adjacent Pip), *Hit and Run* (Zippy: retreats at 30% HP), *Thick Bubble* (Shelly: +40 shield).
- **Support (Patch):** *Group Hug* (heal 2 allies), *Repair Bot* (heals 50% faster).
- **Rare (level 3 only):** one signature ability per unit: *Stompy* "Earthquake" (stuns nearby enemies for 1 s every 10 s), *Zippy* "Afterimage" (first shell aimed at it each battle misses), *Boomer* "Barrage" (every 3rd attack fires 3 shells in a row at one spot), *Pip* "Killing Spree" (+20% damage per kill, up to 3), *Patch* "Emergency Repair" (heals every nearby ally 15 HP every 10 s), *Shelly* "Recharge" (the bubble regains 20 shield every 5 s), *Bruno* "Iron Will" (30% less damage taken below 50% HP), *Sparky* "Mega Bomb" (every 3rd bomb is double damage with a bigger blast).

Guard rails: homing, faster-shell and fire-while-moving upgrades are strong against dodging, so they are mutually exclusive on one unit (placeholder) to keep timing and movement meaningful. Cluster Shot and Barrage are also mutually exclusive (Boomer), because together Barrage would do nothing.

## Names and identity
Each unit gets a random name from a list ("Pip the Brave" appears once a unit earns a title such as *Slayer* at 5 kills). Names appear in the unit card and kill feed to build attachment.

**As built (S7):** titles come from career kills (placeholders in `src/data/names.ts`): 3 kills *the Brave*, 5 *the Slayer*, 10 *the Legend*. The title follows the name on unit cards, the upgrade panel, the results table (with a "New title!" tag the round it is earned) and the match-end top unit. There is no kill feed yet.

## Balance levers
- XP rates and thresholds, upgrade strength and price, starting supply, winner/loser income, deployment cap, deployment cost scaling with level and XP, repair fee, round length caps.
- Comeback: the loser still earns income (smaller than the winner's), and veteran upkeep naturally taxes the leader.
- **Veteran upkeep:** the higher a unit's level and banked XP, the more supply it costs to deploy each round (see `02-gameplay.md`). Levelling a unit is therefore a trade: stronger, but a bigger share of the pool.
- Garage size (20) and the 12-unit deployment limit set how wide a roster can grow.
- Guard rails: upgrade percentages are additive, not multiplicative, to prevent runaway scaling.
