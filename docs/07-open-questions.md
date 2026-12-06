# 07 - Open Questions

## Decided
- **Fallen units return** each round as Wrecked: slightly more damage, more fragile, half banked XP. (`02-gameplay.md`)
- **XP banking:** kill XP is pending for 10 s; dying earlier loses it. (`04-progression.md`)
- **1v1 only, multiplayer only, no bot.**
- **Camera** is locked to the 180 degree arc behind your own side; sprites use 4 directions (3 unique frames, mirrored) for MVP.

## To settle on the new mechanics
1. **Half of what XP?** Half of total banked XP, or only the XP gained during that battle? Currently: total banked XP.
2. **Does a death-revive stay Wrecked for one round or until it earns a survive/kill?** Currently: until it survives a battle.
3. **Can Wrecked units drop a level and lose upgrades?** Currently yes. Alternative: keep the level but reset XP progress.
4. **Does pending XP bank at battle end** if the killer is alive but under 10 s? Currently yes.
5. **Is dying free of supply cost** too forgiving? With free returns, cheap units may suicide into targets. Possible fix: a small supply "repair" fee.
6. **HQ damage formula:** survivors only, or also consider wrecked returns? Currently survivor cost.
7. **Is a wipe still the win condition** when everything returns each round? Yes, battle ends when one side has no units alive, 90 s cap as before.

## Gameplay (still open)
8. Board size and shape: 12 x 16 is a guess.
9. Unit footprint: one tile each, or 2x2 for the biggest units?
10. Terrain and obstacles in MVP?
11. Supply income curve: flat +6 or changing?
12. Combat length: is a 90 s cap right?

## Player experience
13. Hidden placement: is commit-reveal worth the complexity on trusted LAN?
14. Touch controls: drag from tray vs tap-select then tap-tile.

## Art and audio
15. Art production: hand-drawn atlas, AI-assisted, or procedural placeholders for a long time?
16. Faces on units: every unit, or only mechs?

## Technical
17. Pairing UX: is double QR scan acceptable, or add an optional small signalling fallback?
18. Determinism: fixed-point integer maths for all sim values, or floats with strict rules?
19. Hosting: GitHub Pages or other HTTPS host?
20. Does a match need to survive a page reload?

## Naming
21. Final game title and unit names/personalities.
