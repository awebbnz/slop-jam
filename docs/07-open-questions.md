# 07 - Open Questions

## Decided
- **Fallen units return** each round as Wrecked: slightly more damage, more fragile, half the XP they banked in that battle; levels and earlier XP are never lost. Wrecked lasts until the unit survives a battle. (`02-gameplay.md`)
- **Repair fee:** a Wrecked unit costs a little extra to deploy (draft +1).
- **XP banking:** kill XP is pending for 10 s; dying earlier loses it; pending XP banks at battle end if the killer is alive. (`04-progression.md`)
- **Round win condition:** a round ends when one side has no units left (90 s cap as a safety).
- **One supply pool**, not zero-sum: both players earn income each round, the winner more than the loser.
- **Deployment cap:** a limit on how much supply can be spent on deployment per round.
- **Veteran upkeep:** deployment cost rises with a unit's level and XP.
- **Match end:** a player who runs out of supply points loses. HQ health is removed.
- **Terrain:** randomly generated heights from -2 to +3, same every round of a match.
- **Weapons:** artillery, bombs and short-range missiles as primary weapons, small machine guns for light damage.
- **Art direction:** cute, chunky, animated, with oversized legs, heads and cannons; not realistic.
- **1v1 only, multiplayer only, no bot.**
- **Camera** is locked to the 180 degree arc behind your own side; sprites use 4 directions (3 unique frames, mirrored) for MVP.

## To settle on the economy numbers
1. **Income amounts:** draft is winner +8, loser +5. Is that gap right?
2. **Deployment cap:** draft is 10 + 2 per round. Fixed, rising, or tied to something else?
3. **Upkeep scaling:** draft is +1 per level above 1 and +1 per 100 banked XP. Too steep, too flat?
4. **Starting supply:** draft is 30.
5. **Loss trigger:** draft is "supply below your cheapest deployable unit at the start of setup". Or strictly 0?
6. **Do upgrades cost supply** from the same pool, or only level-up picks (free)?
7. **Garage size:** can you hold unlimited units, or is there a roster cap?
8. **Recruiting new units:** base cost paid at first deployment, or a separate purchase?
9. **Selling/discarding units:** allowed, and for what refund?

## To settle on terrain and weapons
10. **Mirrored or asymmetric terrain?** Mirroring keeps it fair; fully random is more varied but can favour a side.
11. **Do the two halves have the same height range,** and can units placed in the -2 pits be hit by anything?
12. **Is the river/midline** still a feature, or does terrain replace it? (Cliffs or water at the centre?)
13. **Weapon-to-unit assignment:** the current roster needs re-theming around artillery/bombs/missiles/MG. Do you want to rename or reshape any of the 8 units?
14. **High-ground bonus:** range only, or also damage and visibility?
15. **Friendly fire** from splash weapons?

## Gameplay (still open)
16. Board size and shape: 12 x 16 is a guess; terrain may change what feels right.
17. Unit footprint: one tile each, or 2x2 for the biggest units?
18. Combat length: is a 90 s cap right?

## Player experience
19. Hidden placement: is commit-reveal worth the complexity on trusted LAN?
20. Touch controls: drag from tray vs tap-select then tap-tile.

## Art and audio
21. Art production: hand-drawn atlas, AI-assisted, or procedural layered parts for a long time?
22. Faces on units: every unit, or only mechs?

## Technical
23. Pairing UX: is double QR scan acceptable, or add an optional small signalling fallback?
24. Determinism: fixed-point integer maths for all sim values, or floats with strict rules?
25. Hosting: GitHub Pages or other HTTPS host?
26. Does a match need to survive a page reload?

## Naming
27. Final game title and unit names/personalities.
