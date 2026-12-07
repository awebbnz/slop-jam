# 00 - Vision

Working title: **Tiny Tanks Tactics** (placeholder)

## Pitch
A cute, colourful, turn-based autobattler played entirely in the browser. Two players share one laptop (hot-seat, pass and play). Each takes a turn to secretly arrange a squad of mini tanks and mechs on their half of a chess-board battlefield, then hands over. When both have set up, they watch the battle together as a replay while the units fight automatically until one side is wiped out. Survivors earn XP, level up, and gain upgrades before the next round, so every unit becomes a little hero with a story.

## Pillars
1. **Setup is the game.** All decisions happen in the setup phase. Combat is a payoff you watch, not something you control. Combat must be readable enough that you can see why you won or lost.
2. **Small units, big personality.** Every unit is a named, collectible character. Losing a veteran should sting; a lucky level-up should feel great.
3. **Cute, not childish.** Bold outlines, flat saturated colour, chunky silhouettes (Mario Kart / Pokemon energy). Readable at a glance on a laptop screen.
4. **Zero friction.** Open a URL and play. No accounts, no server, no install.
5. **Short sessions.** A full match is about 10-15 minutes (5-8 rounds). A round is about 90 seconds of setup plus 30-60 seconds of battle.

## Target platform
Laptop browsers first. Design for larger screens (1366 x 768 and up), mouse or trackpad, and keyboard. Phones, tablets and touch controls are not targets for the first release. Static site, hostable on GitHub Pages.

## Scope for the first playable (MVP)
- 2 players, 1v1, hot-seat on one laptop with a hand-over screen between turns
- 1 map (72 x 48 tile grid since S8b, 36 x 24 before: wide and shallow, split in the middle)
- 8 unit types, 3 levels each, 3 upgrade choices per level-up
- Full match loop: setup, battle, XP/upgrade, repeat, match end
- No accounts, matchmaking, persistence between matches, or AI opponent (multiplayer only, 1v1 only, by design)

## Out of scope (for now)
Two-device play over WebRTC (deferred until after the first release, see `05-networking.md`), online play over the internet, phone and touch layouts, spectators, more than two players, campaign, cosmetics, map editor.

## Inspiration
- **Mechabellum** - split board, unit placement, auto-combat, supply economy
- **Auto Chess / Teamfight Tactics** - round loop, synergies
- **Hero-style RPGs** - persistent named units with XP and upgrades
- **Mario Kart / Pokemon** - chunky friendly art, bold outlines
