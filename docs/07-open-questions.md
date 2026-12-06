# 07 - Open Questions

## Decided
- **Fallen units return** each round as Wrecked: slightly more damage, more fragile, half the XP they banked in that battle; levels and earlier XP are never lost. Wrecked lasts until the unit survives a battle. (`02-gameplay.md`)
- **Repair fee:** returning a Wrecked unit costs a small amount of supply (draft: 1 per unit).
- **XP banking:** kill XP is pending for 10 s; dying earlier loses it; pending XP banks at battle end if the killer is alive. (`04-progression.md`)
- **Round win condition:** a round ends when one side has no units left (90 s cap as a safety).
- **Match end:** a player running out of supply points loses. Supply rises and falls with round results. HQ health is removed.
- **1v1 only, multiplayer only, no bot.**
- **Camera** is locked to the 180 degree arc behind your own side; sprites use 4 directions (3 unique frames, mirrored) for MVP.

## To settle on the supply model
1. **One pool or two?** Draft: a single pool pays for buying units, upgrades and repair fees, and it is also your life total. Spending big therefore brings you closer to losing. Alternative: a spending pool plus a separate resupply pool that only the win/loss swing touches.
2. **Swing size:** draft is survivors' total cost (min 2). Alternatives: fixed amount per round, or growing each round.
3. **Zero-sum or not?** Draft: the winner gains exactly what the loser loses. That is snowbally; the alternative is the loser losing the swing while the winner gains less, or a flat per-round income for both.
4. **Is there per-round income?** The earlier +6 per round is removed in the draft. Without it, supply only moves through results and spending.
5. **At exactly 0 or below:** instant loss, or can the player still fight one more round with units already on the board?
6. **Repair fee size:** flat 1 per unit, or scaled by tier/level?
7. **Starting supply** and how it relates to the match length target of 5-8 rounds.

## Gameplay (still open)
8. Board size and shape: 12 x 16 is a guess.
9. Unit footprint: one tile each, or 2x2 for the biggest units?
10. Terrain and obstacles in MVP?
11. Combat length: is a 90 s cap right?

## Player experience
12. Hidden placement: is commit-reveal worth the complexity on trusted LAN?
13. Touch controls: drag from tray vs tap-select then tap-tile.

## Art and audio
14. Art production: hand-drawn atlas, AI-assisted, or procedural placeholders for a long time?
15. Faces on units: every unit, or only mechs?

## Technical
16. Pairing UX: is double QR scan acceptable, or add an optional small signalling fallback?
17. Determinism: fixed-point integer maths for all sim values, or floats with strict rules?
18. Hosting: GitHub Pages or other HTTPS host?
19. Does a match need to survive a page reload?

## Naming
20. Final game title and unit names/personalities.
