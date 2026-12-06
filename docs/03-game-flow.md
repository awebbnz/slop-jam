# 03 - Game Flow

Two players share one laptop (hot-seat). Two-device play is deferred (see `05-networking.md`).

## Overview
```
Title -> Match start
   -> [ Setup (first player) -> Hand-over -> Setup (second player) -> Battle replay -> Results -> Level-up/Upgrade ] x N
   -> Match end -> Rematch / Title
```

## 1. Title and match start
- Each player enters a nickname. Team colours are fixed (Player A = orange, Player B = teal).
- The match seed is generated locally (and can be typed in, for replaying a board).
- The terrain is generated from the seed and stays the same every round.

## 2. Setup phase (one player at a time, about 60-90 s each, timer)
- Which player sets up first **alternates each round**. Player A goes first in round 1.
- The camera is locked to the 180 degree arc behind the active player's side.
- The active player sees only their own half; the enemy half is hidden.
- Level-ups from the previous round are resolved first (pick 1 of 3 upgrades per levelled unit).
- The player chooses which garage units to deploy (paying each unit's deployment cost, up to the per-round deployment cap), drags or clicks them onto their half, and can move, undeploy (refund within the same setup phase) and upgrade them.
- Each deployed unit is given a **stance** (Aggressive, Balanced, Defensive).
- Terrain is always visible; players plan positions around height and line of sight.
- The player presses **Ready** (button or keyboard shortcut). Timer expiry auto-readies.

## 3. Hand-over
- After the first player is ready, a full-screen cover hides the board: "Pass to Player B". The next player clicks or presses a key to start their setup.
- After the second player is ready, a short "Both ready, battle!" screen, then the replay starts.

## 4. Battle replay (30-60 s)
- The battle is simulated in full from both placements and the round seed, then played back as a replay that both players watch together.
- The camera starts at a **neutral side view** and swings between six preset views (four corner isometric views, left and right side views); tilt and zoom stay adjustable and a key resets it.
- **No fog of war is drawn**: both players see the whole board, every unit and every landing marker.
- Controls: play/pause, speed 1x/2x, restart replay, skip to result.
- Health bars, damage numbers, XP stars as kills occur.

## 5. Results
- Banner "Player A wins the round" (or B), supply income animation (winner gets more than the loser), MVP unit highlight, list of kills and XP gained, survivors listed.
- Fallen units are returned as **Wrecked** (half XP, aggressive but fragile) for the next setup phase; see `02-gameplay.md`.
- Option to watch the replay again.

## 6. Level-up and upgrade
- Units that reached an XP threshold present 3 upgrade cards each (one chosen per level, applied in the next setup phase). Details in `04-progression.md`. Each player makes their choices during their own setup turn so the other player does not see them.
- Income is added, then the next Setup begins.

## 7. Match end
- When a player runs out of supply points: victory/defeat screen with match stats (rounds, kills, top unit), a Rematch button and a back-to-title button.

## Edge cases
- **Page reload:** the match state is saved to `localStorage` after each phase so a reload resumes the match (placeholder, see `07-open-questions.md`).
- **Timeout/stalemate:** 90 s battle cap, then total-HP tiebreak.
