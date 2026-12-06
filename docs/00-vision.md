# 00 - Vision

Working title: **Tiny Tanks Tactics** (placeholder)

## Pitch
A cute, colourful, turn-based autobattler played entirely in the browser. Two players on two devices (same LAN or hotspot) each secretly arrange a squad of mini tanks and mechs on their half of a chess-board battlefield. When both are ready, the units fight automatically until one side is wiped out. Survivors earn XP, level up, and gain upgrades before the next round, so every unit becomes a little hero with a story.

## Pillars
1. **Setup is the game.** All decisions happen in the setup phase. Combat is a payoff you watch, not something you control. Combat must be readable enough that you can see why you won or lost.
2. **Small units, big personality.** Every unit is a named, collectible character. Losing a veteran should sting; a lucky level-up should feel great.
3. **Cute, not childish.** Bold outlines, flat saturated colour, chunky silhouettes (Mario Kart / Pokemon energy). Readable at a glance on a phone.
4. **Zero friction.** Open a URL, pair with a code or QR scan, play. No accounts, no server, no install.
5. **Short sessions.** A full match is about 10-15 minutes (5-8 rounds). A round is about 90 seconds of setup plus 30-60 seconds of battle.

## Target platform
Any modern browser (phone, tablet, laptop). Touch-first controls with mouse support. Static site, hostable on GitHub Pages.

## Scope for the first playable (MVP)
- 2 players, 1v1, devices paired over WebRTC
- 1 map (12 x 16 grid, split in the middle)
- 8 unit types, 3 levels each, 3 upgrade choices per level-up
- Full match loop: setup, battle, XP/upgrade, repeat, match end
- No accounts, matchmaking, persistence between matches, or AI opponent (multiplayer only, 1v1 only, by design)

## Out of scope (for now)
Online play over the internet, spectators, more than two players, campaign, cosmetics, map editor.

## Inspiration
- **Mechabellum** - split board, unit placement, auto-combat, supply economy
- **Auto Chess / Teamfight Tactics** - round loop, synergies
- **Hero-style RPGs** - persistent named units with XP and upgrades
- **Mario Kart / Pokemon** - chunky friendly art, bold outlines
