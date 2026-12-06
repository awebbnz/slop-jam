# 04 - Unit Progression

Units are heroes: each has a name, an XP bar, a level (1-3 in MVP), and a set of chosen upgrades that persist for as long as the unit survives.

## XP
- Kill: XP equal to the victim's cost x 10 (e.g. Stompy kill = 50).
- **Banking:** XP from a kill is *pending* and banks after the killer survives 10 seconds (200 ticks) after that kill. If the killer dies before then, that pending XP is lost. Each kill has its own 10 s timer. Pending XP still banks at the end of a battle if the unit is alive (assumption).
- No assist XP and no survival bonus: banking replaces them.
- When a unit dies it returns Wrecked next round and keeps only half of the XP it banked in that battle. XP and levels from earlier rounds are permanent (see `02-gameplay.md`).
- Thresholds (placeholder): Level 2 at 40 XP, Level 3 at 120 XP.
- Level-ups apply at the end of the round, never mid-battle (keeps combat simple and deterministic).

## Upgrades
At each level-up the unit offers **3 random cards** drawn from its own pool (common to all units, class-specific, and rare). The player picks one. Each card is an immediate stat/behaviour change, no extra supply cost for level-up picks.

Examples:
- **Common:** +20% HP, +15% damage, +0.3 move speed, +1 range, 10% damage reduction.
- **Class:** *Pip* "Squad Spirit" (+10% damage per adjacent Pip); *Boomer* "Big Bang" (+1 splash radius); *Sparky* "Overcharge" (+1 chain target); *Patch* "Group Hug" (heal 2 allies); *Shelly* "Thick Bubble" (+40 shield); *Bruno* "Loud Horn" (taunt range +1); *Zippy* "Hit and Run" (retreats at 30% HP).
- **Rare (level 3 only):** a signature ability, e.g. *Stompy* "Earthquake" (stun nearby enemies for 1 s every 10 s).

## Paid upgrades (supply sink)
Between rounds, any unit can also buy a generic upgrade for supply (e.g. +10% HP for 1 supply, armor plating for 2). This keeps supply meaningful in late rounds and lets weaker units catch up.

## Names and identity
Each unit gets a random name from a list ("Pip the Brave" appears once a unit earns a title such as *Slayer* at 5 kills). Names appear in the unit card and kill feed to build attachment.

## Balance levers
- XP rates and thresholds, upgrade strength, starting supply, winner/loser income, deployment cap, deployment cost scaling with level and XP, repair fee, round length caps.
- Comeback: the loser still earns income (smaller than the winner's), and veteran upkeep naturally taxes the leader.
- **Veteran upkeep:** the higher a unit's level and banked XP, the more supply it costs to deploy each round (see `02-gameplay.md`). Levelling a unit is therefore a trade: stronger, but a bigger share of the deployment cap.
- Guard rails: upgrade percentages are additive, not multiplicative, to prevent runaway scaling.
