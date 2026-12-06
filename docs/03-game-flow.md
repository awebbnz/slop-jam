# 03 - Game Flow

## Overview
```
Title -> Pairing (host/join) -> Match start
   -> [ Setup -> Ready -> Reveal -> Battle -> Results -> Level-up/Upgrade ] x N
   -> Match end -> Rematch / Title
```

## 1. Title and pairing
- **Host** taps "Create match": a code and QR (WebRTC offer) is shown.
- **Guest** taps "Join": scans the QR (or pastes the code), and shows a reply QR/code for the host to scan. Once the data channel opens, both devices show "Connected" with the opponent's chosen nickname.
- Team colours are assigned (host = orange, guest = teal); the host picks the match seed.
- Details in `05-networking.md`.

## 2. Setup phase (about 60-90 s, timer)
- Player chooses which units from their garage to deploy (paying each unit's deployment cost, up to the per-round deployment cap) and drags them onto their half; units can be moved, undeployed (refund within the same setup phase), and upgraded.
- Each deployed unit is given a **stance** (Aggressive, Balanced, Defensive) which is committed and revealed with the placement.
- Terrain is the same every round and always visible; players plan positions around height and line of sight.
- Level-ups from the previous round are resolved first (pick 1 of 3 upgrades per levelled unit).
- Camera is freely rotatable; a toggle shows the last battle's replay heat-map (stretch).
- The player taps **Ready**. A ready player can unready until both are ready. Timer expiry auto-readies.
- Opponent's progress shows only as "Thinking..." / "Ready".

## 3. Reveal
- Each device sends its placement (and upgrades, with a hash commitment sent first to avoid peeking). Both reveal at the same moment; the camera sweeps to a battlefield overview and units pop in with a bounce.

## 4. Battle (30-60 s)
- The deterministic simulation runs locally on both devices from the same inputs and seed. Playback speed 1x/2x, skip available (needs both players' agreement only for the animation, not the result).
- Health bars, damage numbers, XP stars as kills occur. Camera is free but defaults to a slow auto-orbit.
- Every N ticks both devices compare a state hash; a mismatch is flagged (see networking).

## 5. Results
- Banner "Round won/lost", supply income animation (winner gets more than the loser), MVP unit highlight, list of kills and XP gained, survivors listed.
- Fallen units are returned as **Wrecked** (half XP, aggressive but fragile) for the next setup phase; see `02-gameplay.md`.

## 6. Level-up and upgrade
- Units that reached an XP threshold present 3 upgrade cards each (one chosen per level, applied in the next setup phase). Details in `04-progression.md`.
- Income is added, then the next Setup begins.

## 7. Match end
- When a player runs out of supply points: victory/defeat screen with match stats (rounds, kills, top unit), a Rematch button that re-uses the existing connection, and a Leave button.

## Edge cases
- **Disconnect:** pause with a 60 s reconnect window; after that, the remaining player wins by forfeit.
- **Tab backgrounded** (mobile): battle state is deterministic and can be recomputed on return.
- **Timeout/stalemate:** 90 s battle cap, then total-HP tiebreak.
