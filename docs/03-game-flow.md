# 03 - Game Flow

Two players share one laptop (hot-seat). Since S9 they can also play on two devices on the same Wi-Fi (title screen, "Host a game" / "Join a game"): both set up at the same time on their own screens, so there is no hand-over screen, and each device plays the battle itself (see `05-networking.md`).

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

## 2. Setup phase (one player at a time, about 60-90 s each, optional timer)
- Which player sets up first **alternates each round**. Player A goes first in round 1.
- The camera is locked to the 180 degree arc behind the active player's side. It starts fitted so the player's whole half and the midline are visible above the card tray and left of the side panel; A/D (or the arrow keys, or a middle-button or Alt drag) pans along the half, Home recentres (S8b).
- The active player sees only their own half; the enemy half is hidden.
- Level-ups from the previous round are resolved first (pick 1 of 3 upgrades per levelled unit).
- The player chooses which garage units to deploy (paying each unit's deployment cost, up to the per-round deployment cap), drags or clicks them onto their half, and can move, undeploy (refund within the same setup phase) and upgrade them.
- Each deployed unit is given a **stance** (Aggressive, Balanced, Defensive).
- Terrain is always visible; players plan positions around height and line of sight.
- The player presses **Ready** (button or Enter; at least one unit placed). The setup timer is optional and off by default (title screen: Off / 60 s / 90 s); when on, expiry auto-readies.
- Controls: click a garage or tray card, then click a tile of your half; click a placed unit to select it, then click a tile to move it, pick a stance, or remove it. Keys: Enter Ready, T cycle stance, Z undo, Delete/X remove, Esc cancel. "Repeat last setup" re-places last round's squad where it still fits.

## 3. Hand-over
- A full-screen hand-over cover comes before **every** setup, including the first of each round, so the right player has the laptop before anything of theirs is shown.
- After the first player is ready, a full-screen cover hides the board: "Pass to Player B". The next player clicks or presses a key to start their setup.
- After the second player is ready, a short "Both ready, battle!" screen, then the replay starts.

## 4. Battle replay (30-60 s)
- The battle is simulated in full from both placements and the round seed, then played back as a replay that both players watch together.
- The camera starts at a **neutral side view** and swings between six preset views (four corner isometric views, left and right side views), each fitted to show the whole board between the top bar and the transport bar; tilt and zoom stay adjustable and a key resets it.
- **No fog of war is drawn**: both players see the whole board, every unit and every landing marker.
- Controls: play/pause, speed 1x/2x/4x (S cycles), restart replay, skip to result.
- Health bars, damage numbers, XP stars as kills occur.

## 5. Results
- Banner "Player A wins the round" (or B), supply line per player (spent, income, battle damage), MVP unit highlight (most kills, then damage dealt, then survived), list of kills, damage and XP gained, survivors and Wrecked units listed.
- Fallen units are returned as **Wrecked** (half XP, aggressive but fragile) for the next setup phase; see `02-gameplay.md`.
- Option to watch the replay again.

## 6. Level-up and upgrade
- Units that reached an XP threshold present 3 upgrade cards each (one chosen per level, applied in the next setup phase). Details in `04-progression.md`. Each player makes their choices during their own setup turn so the other player does not see them.
- **As built (S7):** there is no separate upgrade screen. The results table marks "Level up!"; in the next setup the unit's garage card has an upgrade badge, and selecting the unit (its card or the unit on the board) opens an upgrade panel on the left with its level, XP, owned upgrades and offer cards. Buying is paid when the battle starts and can be undone until Ready.
- Income is added, then the next Setup begins.

## 7. Match end
- When a player runs out of supply points (or the round cap is reached): victory/defeat screen with match stats (rounds, kills, top unit), a Rematch button and a back-to-title button.

## Edge cases
- **Page reload:** the match state is saved to `localStorage` after each phase so a reload resumes the match. A reload during a setup goes back to that player's hand-over cover, keeping their placements so far (the game saves on every change, not only at phase changes).
- **Timeout/stalemate (S8b):** no HP tiebreak. A safety cap (placeholder 300 s) ends a stalled battle in a draw (income `incomeDraw`, no battle damage); the Defensive release (`02-gameplay.md`, combat rules as built) keeps this rare. The replay banner reads "Draw! (time up)".
