# slop-jam
for slop games

## Tiny Tanks Tactics (working title)
A cute, turn-based tank/mech autobattler for the browser played hot-seat by two players on one laptop. Design proposal:

- [00 - Vision](docs/00-vision.md)
- [01 - Visual design](docs/01-visual-design.md)
- [02 - Gameplay](docs/02-gameplay.md)
- [03 - Game flow](docs/03-game-flow.md)
- [04 - Unit progression](docs/04-progression.md)
- [05 - Networking](docs/05-networking.md)
- [06 - Tech architecture](docs/06-tech-architecture.md)
- [07 - Open questions](docs/07-open-questions.md)
- [08 - Build workflow](docs/08-build-workflow.md)
- [09 - Implementation plan](docs/09-implementation-plan.md)

Working instructions for Claude sessions are in [CLAUDE.md](CLAUDE.md).

Status: S1 to S8 built: a full hot-seat match with upgrades, procedural art and synthesised sound (S8, the first release). Pushes to `main` publish the game to GitHub Pages (set Settings, Pages, Source to "GitHub Actions" once). Next: S8b, a bigger board and longer battles, then S9, two-device play. See [09 - Implementation plan](docs/09-implementation-plan.md#status-and-handoff).

Run it: `npm install`, then `npm run dev` and open the printed URL. `npm test` runs the tests.
