# 09 - Implementation Plan

How the whole game gets built, session by session, and which sessions need the stronger orchestrator.

**First release:** hot-seat on one laptop. Players take turns to set up (with a hand-over screen between them), then watch the battle together as a replay. Two-device networked play is deferred to a later session (see the end of this doc).

## Model policy
- **Orchestrator (director):** one per session. **Opus** by default. **Fable** for the sessions marked as hard below, where most of the work is design under tight constraints (determinism, interacting rules, protocol correctness) rather than volume of code.
- **Sub-agents:** always **Sonnet** or lower. Never Opus or Fable.
  - **Sonnet:** any task that writes logic, tests or rendering code.
  - **Haiku:** mechanical work only: transcribing doc tables into `src/data/`, config boilerplate, running the screenshot script and reporting, renaming, doc index updates.
- The director's model is chosen when the session starts. It cannot change mid-session, so a hard milestone gets its own session.
- The director role and rules are unchanged from `08-build-workflow.md`: interfaces first, one task per file set, verify every diff, commit after each verified task.

## Difficulty ranking
Ranked from hardest. "Why" is what makes it hard for an agent, not just how much code it is.

| Rank | Element | Milestone | Why it is hard | Director |
|---|---|---|---|---|
| 1 | **Deterministic combat sim core** | M1a | Integer maths, stable ordering, state hashing and an event stream that every later milestone depends on. Mistakes show up as replays that do not match their result, and later as two devices disagreeing. The interfaces must also leave room for upgrades (M4) so the sim is not rewritten later. | **Fable** |
| 2 | **Combat rules** (projectiles, landing markers, evade, stances, targeting, taunt, shield, heal, splash, armour, vision, pending XP) | M1b | Many rules interact in one tick loop; order of resolution decides outcomes. Must reproduce the worked balance checks in `02-gameplay.md` (lone Zippy loses to lone Boomer, etc.). | **Fable** |
| 3 | **Upgrade abilities that add new sim mechanics** (Cluster Shot, Delayed Fuse, Homing, Earthquake, Afterimage, Barrage, Reactive Armour, mutual-exclusion guard rails) | M4a | Each one changes projectile or damage behaviour inside the deterministic loop. Low risk if M1a built the hooks well, high risk if not. | **Fable** |
| 4 | Terrain generator with constraints (neighbour diff, connectivity, 2-wide corridor, fairness re-rolls) | M0 | A real algorithm, but self-contained and easy to test exhaustively over 1000 seeds. | Opus |
| 5 | Battle replay renderer (interpolating sim events, arcs, markers, health bars, VFX, play/pause, 1x/2x, restart, skip) | M1c | Large but well-specified once the event stream exists. Performance on integrated laptop graphics needs measuring, not cleverness. | Opus |
| 6 | 3D unit models (visual v2, V2) | V2 | Draw-call budget and merged geometry (outlines included) against the software-renderer frame-rate floor with 24 units; facing, recoil, flash and plant must read in every replay view. | Opus |
| 7 | Lit environment (visual v2, V1) | V1 | Lit board, shadows and fog on 72 x 48 at both laptop sizes, without losing frame rate or the read of team halves and river; the world edge must never show. | Opus |
| 8 | Destructible landscape props (visual v2, V4) | V4 | Destruction derived from the replay timeline (correct after scrub and skip), and persistence across rounds and save/reload without touching the sim or any hash. | Opus |
| 9 | Hot-seat match loop: phase state machine, hand-over screens, economy, garage, Wrecked, setup UI | M2 | Many rules but each is simple and data-driven; good unit-test coverage is straightforward. | Opus |
| 10 | Camera with two modes (arc-clamped setup, free replay) and mouse/keyboard input | M0 | Small scope now that touch is out. | Opus |
| 11 | Progression UI and economy (XP thresholds, offers, buying, card UI) | M4b | Rules and UI on top of existing systems. | Opus |
| 12 | Art, audio, results screens, GitHub Pages deploy | M5 | Volume work. | Opus |
| (later) | Networking: QR pairing, protocol, commit-reveal, desync and reconnect | M3 | No signalling server, SDP must fit a QR code, phase-validated protocol, recovery paths, real-device testing. | **Fable** |

## Status and handoff

**S9 (two-device mode) is merged to `main` (PR #17, from branch `claude/great-pasteur-xakk5y`) and real-device tested by Aidan: no game-breaking bugs. The game is a working alpha, hot-seat and two-device mode both run end to end. Finer playtest feedback (balance, battle length, the open S8b findings, frame rate on a real laptop) is still pending and will come as separate patch sessions. See "What S9 added" below.**

**S1 to S8 are complete and on `main`.** S8 (M5 polish and deploy, the first release) was merged on 2026-12-07 from branch `claude/dreamy-gauss-es7mt7`. Pushes to `main` publish the game to GitHub Pages once Pages is set to "GitHub Actions" in the repository settings. **S8b (bigger board and battle pacing, Opus) is done and merged to `main`** from branch `claude/great-brahmagupta-5p94tq` (see "What S8b added" below). **S9 (two-device mode) is merged and real-device tested** (see above). Visual v2 V1 (environment) and V2 (unit models) are built behind `?style=v2` on branch `claude/gifted-wright-l8am1p`, waiting for Aidan's review and merge (see "What V1 and V2 added"). Still to do: Aidan's finer playtest feedback (battle length with real setups, unit size at whole-board views, frame rate) and answers to the S8b findings, for later patch sessions. Aidan confirmed the S7 decisions and chose the S8 tuning changes (`07-open-questions.md`, "Decided at the start of S8").

**Visual v2 is approved** (Aidan, 2026-12-07; `10-visual-v2-handover.md`, mock-up `mockups/visual-v2.html`): real 3D low-poly unit meshes instead of billboards, two environment themes (Temperate Valley and Golden Hour) chosen from the map seed, unit outlines in dark grey instead of navy pending Aidan's side-by-side comparison, and small destructible landscape props drawn as sprites. It runs as sessions V1, V2, V4 and V3 (Opus), render only and behind `?style=v2`. **V1, V2 and S9 can run in parallel** because they touch different files (see the V sections under Sessions); V4 follows V1, V3 comes last.

### What V1 and V2 added (visual v2 environment and unit models)
Built together on branch `claude/gifted-wright-l8am1p` (director on Opus, sub-agents on Sonnet), render only and behind `?style=v2`; the classic look stays the default and is pixel-identical to `main`. No change under `src/sim/` or `src/net/`, and no game rule, tuning number or golden hash changed. As-built detail and the deviations from the plan: `10-visual-v2-handover.md`, "As built (V1 and V2)".
- **V1:** `src/data/themes.ts` (Valley, Golden Hour), `themeForSeed` and `resolveTheme` (`src/render/theme.ts`, even seeds Valley, odd Golden Hour, `?theme=` override), `src/render/environment.ts` (sky dome, hemisphere and sun with a fitted shadow camera, fog, ground plane, merged hills, instanced trees and rocks, clouds), the v2 board in `src/render/board.ts` (one lit flat-shaded vertex-colour mesh with per-tile jitter, sand river banks, dirt and rock sides, a dirt border, a 5-5.5% team tint, an animated water strip and stepping stones), and `src/render/stage.ts` (renderer setup and the stage for `app.ts`, `debug-main.ts` and the previews).
- **V2:** the model kit and eight builders in `src/render/models/` (9 to 16 meshes per unit), the v2 path in `src/render/units.ts` (model scaled to `unitScale / footprint`, heading via `modelYaw`, markers and bars unchanged), 3D portraits (`models/portrait.ts`, behind `unitPortrait`), the model gallery (`preview/units.html?style=v2&gallery=1`, `&outline=compare`).
- **D11:** Golden Hour teal fixed (`teamPaint.B = #14b8e4`, unit self-light 0.12); the hue probe passes in both themes and both quality tiers.
- **D10:** Aidan picked dark grey `#2a2c31` outlines (navy compared side by side).
- **Quality tiers:** high (full look) on real GPUs, low on software renderers (`?quality=` overrides): unlit baked lighting, no shadows, outlines, sky, ground, hills, clouds or scenery. On SwiftShader the full look runs at about 7 fps and the low tier within about 1-4 fps of classic, measured back to back (table in `10-visual-v2-handover.md`, "As built"); the absolute floor moved with the container's load during the session (classic 48 then 40 fps at 1366 x 768), so the real-laptop numbers decide.
- **Scripts:** `npm run shots:v2` (hue probe in both tiers, both themes in setup and replay at 1366 x 768 and 1920 x 1080, the four corner views, a debug battle in both tiers, the gallery and the outline comparison; into `screenshots/v2/`, git-ignored) and `npm run replay:fps -- --style=v2 [--theme=] [--quality=]` with a draw-call column.
- **Checks by the director:** every sub-agent diff read and re-tested; `npm test` (923 passed, 1 skipped), `npm run build`, `npm run test:browser`, `npm run test:hotseat`, `npm run test:net` (all on the default classic style); `git diff origin/main -- src/sim src/net tests/golden` empty; the classic board and units preview pages pixel-identical to `origin/main` with the clock frozen; `npm run shots:v2` PASS (29 screenshots, facing checked in the four corner views).

### Notes for V4 (landscape props)
- Theme data: `THEMES[id]` in `src/data/themes.ts`; the active theme for the current map is `activeTheme()` in `src/render/style.ts`, set by `createStage`. Put prop palettes in `ThemeDef` (or in `src/data/props.ts` keyed by `ThemeId`). The board's colours are `grass`, `high`, `sand`, `dirt`, `rock`, `water`, `stone`.
- Build the prop layer next to the stage: `createStage` adds the board and environment; the prop layer is a separate object (`createPropLayer`) owned by V4. Keep the board heights from `layout.ts` (`tileTopY`).
- Quality tier: read `getQuality()`. In the low tier the scene has no fog, no shadow map and no tone mapping (sprites should set `toneMapped: false` anyway, like markers and bars, so they keep their colours in both tiers). The low tier was cut to the bone to reach the software floor (board plus units only): props there must be cheap (one instanced or merged billboard mesh, few triangles), and measure `npm run replay:fps -- --style=v2` before and after.
- Draw calls: a 24-unit v2 replay is about 230-280 calls in the high tier (`renderer.info.render.calls`), well under the 500 budget; props should add a handful (instanced), not one per prop.
- `propsDestroyed` stays out of the state hash and `sync` (S9 notes in `05-networking.md`).

### Notes for V3 (polish and switch-over)
- The replay effects layer (`src/render/replay/effects.ts`) is not restyled; its sprites are tone mapped in the high tier and not in the low tier.
- Shelly's 3D dome and the replay's existing shield bubble effect both show while the shield is up; keep one in V3.
- Turrets sway gently at idle; they do not aim yet (`aimYaw` in V3).
- Golden Hour's water strip reads grey-blue under the warm light; worth a per-theme tweak.
- Before making v2 the default: decide whether the low tier should also engage on slow GPUs (today it is chosen only from the renderer name), and check the real-laptop numbers from Aidan.

### What S9 added (two-device mode)
Built on branch `claude/great-pasteur-xakk5y`: started on Fable (spike, protocol, session, transport, screens, app wiring), paused on 2026-12-07 for credits, finished on Opus (end-to-end checks, session tests, fixes, docs). Hot-seat code paths are unchanged apart from guarded `if (net)` branches in `src/app/app.ts`; no game rule or tuning number was changed. Design as built: `05-networking.md`; modules: `06-tech-architecture.md` "Two-device mode (built in S9)"; decisions for Aidan: `07-open-questions.md` "Decided during S9".
- **Spike (`spikes/sdp-qr/`):** a LAN-only data-channel offer is 560-590 chars and deflate barely helps, but a **compact code** (ICE ufrag and pwd, DTLS fingerprint, host candidates) is **95-111 chars** (QR version 5-7; 133-149 as a join link). Two Chromium pages connect through the codes alone (mDNS names and raw IPs), also with a 75 s late answer. One QR each way.
- **Model:** host = side A, guest = side B; both advance the same `MatchState` with the hot-seat reducer (`resolveNetRound`, `advanceNetRound`); only inputs travel. Simultaneous setups with commit (= Ready, final) then reveal; one `result` per round (battle checkpoints and state hash); host-authoritative `sync` on a desync; reconnect by pairing again (both restart the host's current stage; no 60 s forfeit); unit ids odd for A and even for B; no hand-over screen. Render-only match fields (visual v2 `propsDestroyed`) are left out of the state hash and of `sync`.
- **Fixed in the Opus sitting:** "Pair again" on the page that was not reloaded left its match blank (fixed, and that page keeps its setup in progress); the connection chip overlapped the setup top bar and the replay scoreboard (moved to 78 px); an error or "opponent left" notice now closes the link and drops the snapshot; the camera scanner falls back to `jsqr` where `BarcodeDetector` cannot read QR codes; Copy works without the clipboard API; the host's Connect waits for its offer; the chip names the peer from the match; the title subtitle covers both modes.
- **Tests:** `tests/net-session.test.ts` (42: handshake, mismatches, secrecy, every violation code, a whole match checked against the hot-seat reducer, rematch, desync fallback including next-before-sync, reconnect cases, snapshot restore, render-only fields; the `sync` at the end of a 10-round match is 18.8 KB), plus `net-validate`, `net-sdp-codec`, `net-sha256`, `net-screens`.
- **Checks by the director:** `npm test` (837), `npm run build`, `npm run test:browser` (Chromium matches Node for all 60 battles); `npm run test:net` (`scripts/net-e2e.mjs`, two pages through the real app: pairing through the title and wizard, a whole 10-round match with equal state hashes, winners and no desync every round, rematch, a guest reload mid-setup and a host reload at the results followed by "Pair again", closing the guest's page shows "Connection lost" on the host, a `#j=` join link, no page or console errors; 160 PASS, 0 FAIL with `--timer`, which adds the 60 s setup timer auto-ready case); `node scripts/net-pairing-check.mjs`; screenshots at 1366 x 768 and 1920 x 1080 (title, both wizards, waiting cards over setup and results, the notice, the chip in setup and replay, in `screenshots/net/`, git-ignored). **Hot-seat unchanged:** `npm run test:hotseat` (`scripts/hotseat-e2e.mjs`) plays a full match against the production build at 1366 x 768 and 1920 x 1080 (10 rounds each, phases in order, hand-over covers, a reload in round 2's second setup resumes at the cover with the draft, match end, back to title; `net()` null throughout; no page errors): 393 PASS, 0 FAIL; screenshots in `screenshots/hotseat/`.
- **Rough edges left:** recruit names from the peer are only length-checked (display only); the camera scanner has never run (no camera in the container).

**Real-device testing (done by Aidan after the merge; no game-breaking bugs found). The list that was checked:** pairing two laptops on the same Wi-Fi by webcam QR scan (and by copy and paste); a phone scanning the host's QR with its camera app and joining through the link; Chrome with Firefox and with Safari (the rebuilt SDP is only proven Chromium to Chromium); a guest network or client-isolated Wi-Fi and the phone-hotspot fallback; the camera permission prompt on the GitHub Pages https site, and camera scanning in desktop Chrome on Windows (where the `jsqr` fallback should take over); a laptop going to sleep mid-match and "Pair again"; a full match on two devices with the results agreeing.

### What S8b added (bigger board and battle pacing)
Built on branch `claude/great-brahmagupta-5p94tq` over two sittings (paused once at the account's spend limit; the second sitting reviewed and finished the unreviewed WIP).
- **Board 72 x 48** (halves 72 x 24) from `TERRAIN.width/height` in `src/data/terrain.ts`; hill knobs in data (10-16 features, radius scale 2). Generation stays fast (50 seeds in about 0.1 s).
- **End rule:** safety cap 6000 ticks (300 s) ending in a draw, no HP tiebreak. **Defensive release:** after 20 s with **no hit landed** on any unit, Defensive units act as Balanced (Aidan chose hits over shots during S8b; see Findings).
- **Tuning (Aidan's choice):** +30% HP for every unit. **Patch's melee wrench** (Aidan's request): 8 damage every 20 ticks, reach 3, heal first and never chase.
- **Pathfinding:** A* rewritten for speed with identical paths apart from the octile heuristic (scratch buffers with generation stamps, decrease-key heap on an exact packed key, cached block heights). `scripts/path-bench.mjs`: 20.2 s -> about 4.5 s (4-4.7x); `battle:stats` about 0.5 s per battle.
- **Camera:** fitted distances (setup: the player's whole half and the midline, clear of the card tray and the side panel; replay presets: the whole board between the bars), refit on resize, setup pan along x (A/D, arrows, middle or Alt drag), Home recentres. Fixed a fit bug (unnormalised right vector) in the WIP.
- **Replay:** 4x speed (S cycles 1x/2x/4x), "Draw! (time up)" banner, "Defensive units advance" note; a step starting on the last tick no longer jumps.
- **Save version 3:** pre-S8b saves are refused.
- **Checks by the director:** `npm test` (723 tests), `npm run build`, `npm run test:browser` (Chromium matches Node for all 60 battles); Playwright screenshots at 1366 x 768 and 1920 x 1080 of setup A and B and the replay; a full hot-seat match from title to match end at both sizes against the production build (Sonnet-driven, 4 rounds each, no page errors; the only console output is SwiftShader's "GPU stall due to ReadPixels" warning). Setup message line 20 px above the tray (6.6 px once garage cards make the tray taller), no overlap.

**Measurements** (`npm run battle:stats 100`, final rules):

| Battles | Median | p10 | p90 | Draws at cap |
|---|---|---|---|---|
| 12 v 12, no upgrades | 74 s | 43 s | 147 s | 0 |
| 12 v 12, random upgrades | 74 s | 44 s | 140 s | 0 |
| 4-8 a side | 66 s | 34 s | 121 s | 2 |

Before S8b tuning (board change only): medians 68 / 66 / 53 s with 10 / 14 / 8 draws.

`npm run replay:fps` (SwiftShader, so a floor): 39-41 fps at 1366 x 768 and 26 fps at 1920 x 1080 with the replay update at 0.2-0.3 ms per frame. Below S4's recorded 42-49 / 27, but `main` (36 x 24) measured 34-36 / 21-23 in the same container on the same day, so the container is slower than S4's and the big board is not slower than the old one. Still to do: Aidan on a real laptop.

### Findings for Aidan (after S8b)
- **Battles are still below the 90 s target on scripted setups** (median 74 s). HP has diminishing returns (+40% gave 77 s). Scripted squads start anywhere in their half, often at the midline (first shot at about 0 s), so real setups placed further back will run longer: check in playtesting before tuning further. Other levers need your go-ahead: lower damage, or slower fights at range.
- **Why the release counts hits, not shots:** with shots, 10-14 of 100 battles ran to the cap because artillery kept shelling a lone unit that dodged every shell (often an unarmed Patch).
- **Patch's wrench rarely decides fights:** every enemy weapon reaches 4 tiles or more and units stop at their own range, so Patch mostly hits units walking past (about half of the battles with a Patch see a swing; 14 kills in 100 battles). If you want it to matter more: more reach, or "fight when alone".
- **Units are small at the whole-board views** (about 25-35 px at 1366 x 768); zoom and the setup pan help. Worth a look on a real laptop.
- **Match length** (the S8 economy finding) was left alone as agreed: the full hot-seat matches in testing ended in 4 rounds.
- The draw at the safety cap reading of "remove the tiebreak" is still the director's, for you to confirm (`07-open-questions.md`).

### What S8 added (polish, deploy, tuning)
- **Art pass:** procedural sprites get a stamped outer outline, cheeks and smiles; **Wrecked** units are dented, cracked, sooty and taped, with angry brows, smoke puffs and an angry-face icon (in setup and in the replay). **Portraits** of every unit on the setup cards, the upgrade panel, the results rows, the MVP block and the match end.
- **Colour-blind markers:** a filled circle (Orange) or diamond (Teal) with a bold ring under every unit and a matching pip on its health bar (Teal's old ring was a square in world axes; it is a true diamond now).
- **Audio:** synthesised SFX and two music loops, locked until the first click or key, mute toggle (button, M key) saved between visits; replay events become thinned sound cues.
- **Screens:** compact results tables (portrait, name and kind, one-line status, "New title" and "Lv N" chips); a match-end finale with a round-by-round strip, a stats table (rounds won, supply left, kills, units lost, damage dealt) and the top three units.
- **Deploy:** `.github/workflows/deploy.yml` (tests, build, GitHub Pages).
- **Tuning (Aidan's choices):** evade reaction delay 8 ticks (was 4), +25% HP for every unit, Bigger Guns gives machine-gun bullets +1 instead of +15%, battle damage 75% (was 100%), starting supply 36 (was 30). Golden hashes regenerated; `tests/tuning-s8.test.ts` covers Bigger Guns and artillery against Bruno.
- **Checks by the director:** `npm test` (686 tests), `npm run build`, `npm run test:browser` (Chromium matches Node for all 60 battles), a scripted Playwright match from title to match end at 1366 x 768 and 1920 x 1080 against the production build (`vite preview`) with no page or console errors; the setup message measured 20 px above the card tray at both sizes (the tray height did not change); sound unlock by click and by the M key checked in the browser.
- **Process note:** the tuning sub-agent stopped at the account's spend limit before finishing; the director reviewed its diff, wrote the missing tests and ran the measurements below.

### Findings for Aidan (after the S8 tuning)
- **1 v 1 against a Balanced Bruno:** with the 4-tick delay artillery never hit it; now Stompy hits it 3 times and wins, Boomer hits it twice and still loses (Boomer has 56 HP).
- **Matches are still short:** 30 scripted matches (simple squads of 4-7 units): median 3 rounds before (2-5), **4 rounds after** (3-10), target 5-8. 3 of the 30 now run to the 10-round cap: with 75% battle damage a lone 1-cost survivor costs the loser 0 supply (rounded down), so two weak squads can trade without anyone running out. Levers: income, the rounding (round up, or a minimum of 1), or battle damage back toward 100% with more starting supply.
- **Battle length (`npm run battle:stats 100`, random 12 v 12):** median 34.8 s (was 30.5), p10 19.6 s (18.9), 10 timeouts (10), **49 of 100 in the 30-60 s target (was 40)**. With random upgrades: median 32.7 s (34 before), 7 timeouts (17), 48 in target. Better, but about half the battles are still under 30 s; real squads of 4-6 units were shorter than this in S5.
- **Replay quirk (pre-existing):** a unit that starts a step and dies in the same tick is drawn at the step's end for its last moment (a one-tile jump under the death puff). The new numbers made it show on two test seeds, so `tests/replay-timeline.test.ts` now allows it; worth fixing in the timeline later.
- **Sound is checked by numbers, not by ear:** every sound is non-silent and peaks below clipping, but levels and taste need a listen on real speakers.
- The +15% damage open question (combat model 5) is settled by Bigger Guns +1 for machine guns.

### Notes for S9
- `src/audio/` and the screens are DOM-only and need no change for two devices; the replay's `onAdvance` hook drives sound from events, so a networked replay gets sound for free.
- The setup message line still sits at `bottom:186px` above the tray; recheck if the cards change size.
- Still no kill feed.
- **After S8b:** the board is 72 x 48, so a placement message carries bigger coordinates (still small: up to 12 units x position, kind, stance, upgrades); terrain is still regenerated from the seed, not sent. A battle can run up to 6000 ticks (the safety cap), so hash exchange and desync checks should not assume 90 s. Save version is 3.
- Open S8b findings that may change rules before S9 is tested: battle length tuning, Patch's wrench reach, the draw-at-cap reading (see "Findings for Aidan (after S8b)").
- **Visual v2 props (V4):** V4 will add an optional, render-only `MatchState.propsDestroyed?: readonly number[]` (sorted prop ids). Both devices derive it from the same battle events: it is never sent, never hashed, and missing means none. S9's save format and protocol must not reject or strip unknown optional render-only fields. Today `stateHash` (`src/net/protocol.ts`) hashes the canonical JSON of the whole `MatchState` and `sync` sends `base` whole, so S9 should leave render-only fields out of both (the receiving device derives its own). `deserializeMatch` and `parseMessage` already let unknown fields through.

### What S7 added (progression loop)
- **Offers and buying:** a unit that levels up gets an offer of up to 3 upgrades (`drawOffer`, seeded by round, unit and level). The owner buys one in their own setup from an upgrade panel (select the unit); the purchase sits in `SetupDraft.purchases`, is paid when the battle starts (so the opponent cannot read it off the supply meter), can be undone until Ready, and does not count against the deployment cap. The offer stays until used or replaced by the next level-up. `buildBattleInput` gives the sim `wrecked` first, then the canonical upgrades. Decisions the design left open are in `07-open-questions.md` "Decided during S7" for Aidan to review.
- **Titles:** career kills give *the Brave* (3), *the Slayer* (5), *the Legend* (10); shown on cards, the panel, results (with "New title!") and the match-end top unit.
- **Upkeep scaling** was already built in S5 (level and XP surcharges); upgrades do not add to it.
- **Modules:** `src/game/progression.ts`, purchase rules in `src/game/rules.ts`, `src/app/unit-panel.ts` (pure panel model), the HUD panel and card badges in `src/ui/setup-hud.ts`, results changes in `src/ui/screens.ts`. Save format 2 with a migration from version 1.
- **Replay:** `proc` rings (Earthquake, Reactive Armour, Emergency Repair), the Afterimage flash, and stunned / slowed / Killing Spree markers; Thick Bubble's bubble now starts full (the `spawn` event carries the starting shield; the battles are unchanged: golden hashes pass and the event fingerprint is identical apart from the new field).
- **Tests:** `tests/game-progression.test.ts`, `tests/unit-panel.test.ts`, additions to the rules, match, screens, HUD and replay tests. `npm test` has 654 tests. `npm run test:browser`: Chromium matches Node for all 60 battles.
- **Checks by the director:** screenshots of the badge, panel, a purchase and the results at 1366 x 768 and 1920 x 1080; replay crops of each new visual; a scripted 4-round match in the real app that buys an offer through the panel, with no page errors.

### Notes for S8
- The setup message line sits above the card tray (`bottom:186px` in `setup-hud.ts`); recheck if the tray height changes with real card art.
- The Earthquake ring (6 tiles) is large and can run under the HUD in the default view; fine for now.
- When a slow expires and is re-applied in the same tick the marker pops in again (the sim emits removed then applied).
- No kill feed exists yet (titles would appear there too).

### What S6 added (upgrade mechanics)
- **Every upgrade in `04-progression.md` works in the sim** (36 upgrades; Lead has three ranks). After Aidan's review of S6 five rare upgrades were added so every unit has one (Killing Spree, Emergency Repair, Recharge, Iron Will, Mega Bomb), Cluster Shot and Barrage became mutually exclusive, Armour Piercing gained a minimum of 2 damage per bullet (`Hit.minDamage`), Barrage now triggers on every 3rd attack, and the S6 design decisions were confirmed. The table is `src/data/upgrades.ts`; the rules as built, with every placeholder number, are in `02-gameplay.md` "Upgrade rules as built (S6)"; the choices the design left open are listed in `07-open-questions.md` ("Decided during S6") for Aidan to review.
- **How they plug in:** stat-only upgrades are modifiers. Eleven use hooks (`src/sim/upgrades/projectiles.ts`, `reactive.ts`). Four needed a rule in the tick loop, each switched by a new stat that is 0 without the upgrade: RETREAT in MOVEMENT (`retreatHpBp`), a stun gate in FIRING (`stun`), several heals per pulse (`healTargets`), and extra high-ground range (`highRange`). The tick-order header of `src/sim/sim.ts` is updated and has a new UPGRADES section. New events: `aim` (landing point moved) and `proc` (ability triggered). Statuses `slowed` and `stunned` are in `src/data/effects.ts`.
- **Guard rails:** `EffectDef.excludes` (Faster Shells / Run and Gun / Homing, and Lead / Homing) and the new `EffectDef.kinds` are checked by `createBattle`, so an illegal input is rejected (this is also what the networked mode will rely on).
- **Purchase side for S7:** `src/game/upgrades.ts`: `upgradePool(kind, level)`, `nextPrice`, `buyBlock` (why a purchase is not allowed), `addUpgrade`, `canonicalUpgrades`.
- **Tests:** `tests/upgrades-projectiles.test.ts`, `tests/upgrades-reactive.test.ts`, `tests/upgrades-stats.test.ts` (a test per upgrade), `tests/game-upgrades.test.ts` (table checks, guard rails, purchase helpers). `tests/upgrades-rare.test.ts` and `tests/upgrades-tuning.test.ts` cover the changes made after the review. `npm test` has 609 tests.
- **Determinism:** existing battles are unchanged: the event stream of the 40 scripted battles has the same fingerprint before and after S6 (`node scripts/event-fingerprint.mjs`). The golden hashes were regenerated because the new stats are part of the hashed state, and 20 battles with random legal upgrades were added (`scriptedBattle(seed, { upgrades: true })`). `npm run test:browser`: Chromium matches Node for all 60 (Firefox and WebKit are still not installed in the cloud container). `npm run battle:stats 100 upgrades`: 100 upgraded 12 v 12 battles, each run twice, all identical.

### Findings for Aidan (not tuned in S6)
- **+15% damage does nothing for a lone Zippy or Pip:** 3 and 4 damage round back down to 3 and 4. It only helps them together with another bonus (Hot Rounds, Squad Spirit, Wrecked). Options: make it +1 damage or +25% for machine guns, or do not offer it to them.
- **Battle length with upgrades:** median 34 s over 100 random upgraded battles (30.5 s without), 17 hit the 90 s cap (10 without). Random upgrades on random squads, so only a rough signal.
- **Afterimage rarely matters in random battles** (4 triggers in 100 battles): a moving Zippy is seldom hit by a shell aimed at it anyway.
- Settled after the review: Armour Piercing and Barrage (see `07-open-questions.md`, Decided). The +15% damage finding above is still open (combat model 5).

### Notes for S7 (progression loop)
- Store a unit's upgrades as `EffectRef[]` (`{ id, stacks }`, stacks = rank) on `UnitRecord`. Use `buyBlock` before a purchase and `addUpgrade` to apply it. In `buildBattleInput` put `wrecked` first, then `canonicalUpgrades(record.upgrades)`: the order decides how hooks stack, and `createBattle` throws on anything illegal.
- Offer three cards from `upgradePool(kind, level)` minus the ones `buyBlock` rejects; `nextPrice` gives the price (Lead 2 / 4 / 8). Card name and text are `UpgradeDef.name` and `text`.
- The replay already follows a re-aimed missile's landing marker (`ReplayShot.aims`, `shotAimAt`). **Not drawn yet:** `proc` events (Earthquake and Reactive Armour rings, an Afterimage flash), and any sign that a unit is slowed or stunned (`effect` events with `slowed` / `stunned`). Cluster parts, follow-up shells and re-explosions are ordinary shots with `gen` 1 and draw like any other. S7 or S8 should add these.
- The save format has no upgrades field yet; adding one needs a default for saved matches from before S7.

### What S5 added (hot-seat match loop)
- **Decisions (start of S5, recorded in `07-open-questions.md`):** loss below the cheapest deployment cost; **battle damage** (loser pays the base cost of the winner's survivors) and a **10-round cap**, because supply could otherwise never run out; garage starts empty (all units recruited from the tray); discard to make room, no refund; offers saved until the next level-up (S7); click-to-place controls; optional setup timer (off by default); MVP by kills, then damage; GitHub Pages and `localStorage` save.
- **Modules:** `src/game/` (pure: `types.ts`, `rules.ts`, `match.ts`), `src/data/economy.ts`, `src/data/names.ts`, `src/app/app.ts` (wiring), `src/render/placement.ts` (board picking, half highlight, cursor, selection ring), `src/ui/setup-hud.ts`, `src/ui/screens.ts` (title, hand-over, battle ready, results, match end). `src/main.ts` starts the game; the old debug page is `src/debug-main.ts` at `?debug=1` (or `?seed=N&battle=1`, which `npm run replay:fps` uses). Details in `06-tech-architecture.md` "Match loop (built in S5)".
- **Tests:** `tests/game-rules.test.ts`, `tests/match.test.ts` (every action in every wrong phase, a full round, save round trip, a scripted whole match), helper tests for the HUD, screens and placement (with a headless pick). `npm test` has 433 tests.
- **Checks by the director:** a scripted Playwright match from title to match end at 1366 x 768 and 1920 x 1080, with "watch again" in round 1 and a page reload during round 2's second setup (resumes at that player's hand-over cover with their draft); no page or console errors. Screenshots of every phase.

### Findings for Aidan (not tuned in S5)
- **Matches are short:** scripted matches end in 3-4 rounds (target 5-8). Battle damage at 100% of the survivors' base cost snowballs quickly; `battleDamageBp` in `src/data/economy.ts` is the lever (50% would roughly double match length), and so are income and starting supply.
- **Battles are short with real placements too:** 4-17 s in the scripted matches (squads of 4-6 units in two rows), below the 30-60 s target; consistent with combat model finding 4.
- **Headless rendering note:** in the cloud container's software renderer, a panel `box-shadow` on a scrolling, centred panel was composited at the wrong place (a navy block over the sky). Fixed by using a thicker border instead; worth a glance on a real browser.

### Notes for S7 (progression loop)
- Level is already derived from XP at round end (`levelForXp`, thresholds in `ECONOMY.levelXp`) and `UnitRoundLine` has `levelBefore`/`levelAfter`; the results screen shows a "Level up!" tag. Offers, cards and buying go in the setup phase of each player (`03-game-flow.md` 6): add an `offers` field to `UnitRecord` and spend from `PlayerState.supply` outside the deployment cap.
- Upgrade effects go into `UnitSetup.effects` in `buildBattleInput` (`src/game/rules.ts`), after Wrecked.
- The phase machine has no Upgrade phase yet; offers can live inside setup, so it may not need one.
- Setup keys in use: Enter, T, Z, Delete/Backspace/X, Esc. Camera keys: Q, E, R, F, +, -, Home (and 1-9 in the replay).

### What S4 added (battle replay)
- **Modules:** `src/render/replay/` with `types.ts` (interfaces, time and coordinate rules), `timeline.ts` (`buildTimeline(events)`: keyframes and series from `SimEvent[]` only), `clock.ts` (t, play/pause, 1x/2x, restart, skip, seek), `player.ts` (`createReplayPlayer(parent, map, events, hudRoot)`: wires everything per frame), `effects.ts` (projectiles with arcs and trails, landing markers, bursts, damage/heal numbers, death puffs with spinning cap, XP stars, shield bubbles), `pose.ts`. `src/render/units.ts` gains `setPose` (fractional position, smooth heading, move and recoil animation, white hit-flash overlay, health and shield bars) and now places units at the centre of their 2x2 block (S1 follow-up done). `src/ui/replay-hud.ts` is the DOM HUD (controls, scrub bar, scoreboard, result banner). Details in `06-tech-architecture.md` "Battle replay".
- **Rule that keeps it correct:** everything drawn is a pure function of the playback time t (effects keep no state between frames), so restart, skip, scrubbing and 2x speed cannot drift from the battle.
- **Keys:** Space play/pause, S speed, Backspace restart, Enter skip; camera keys unchanged.
- **Debug page:** Battle!/Stop button, or `?seed=N&battle=1`, plays `scriptedBattle(seed, { maxTicks: 1800 })`. `window.__replay` exposes the player for scripts.
- **Tests:** `tests/replay-timeline.test.ts` (synthetic steps, re-timing, back-to-back steps, death mid-step, turning, discrete state at event ticks, real battles: arrival positions, hp, outcomes, continuity), `tests/replay-clock.test.ts`, helper tests for effects and HUD. `npm test` has 331 tests.
- **Checks done by the director:** screenshots at 1366 x 768 and 1920 x 1080 from several replay views; scrubbing eight full battles every 5 ticks with no page errors; keyboard shortcuts (including Space while a HUD button has focus) and scrub-bar seeking.

### Frame rate (S4 finish line)
`npm run replay:fps [seeds]` plays whole battles at 2x with 24 units at 1366 x 768 and 1920 x 1080 and reports frame times and the CPU cost of the replay update. In the cloud container Chromium renders WebGL in software (SwiftShader), so the numbers are a floor: about 42-49 fps at 1366 x 768 and 27 fps at 1920 x 1080, **the same as an empty board without units** (48 and 26.6 fps), so the limit there is software fill rate, not the replay. The replay update itself costs about 0.2 ms per frame (95th percentile under 1 ms). **Still to do: Aidan to run `npm run dev` with `?seed=3&battle=1` on a real laptop with integrated graphics and confirm 60 fps** (or run `npm run replay:fps` locally).

### Notes for S5 (match loop)
- Play a battle with `createReplayPlayer(scene, map, simulate(input).events, hudRoot)`; call `update(dt, time, cameraYaw)` each frame and `dispose()` when leaving the phase. `clock.ended` says the result is decided; "watch again" is `clock.restart()`. The result banner text comes from `timeline.winner` and `endReason`; the results screen should read `SimResult.outcomes`.
- The player creates its own unit layer for the battle; hide the setup layer while it runs (as `main.ts` does).
- The HUD listens for Space, S, Backspace and Enter while visible; the setup UI should not bind those, or should dispose the replay HUD first.
- Effects are tuned by eye on placeholder sizes: landing bursts scale with the splash radius, numbers rise 0.6 world units. Recheck with real sprites in S8. Pools drop effects silently when full (160 numbers, 64 shots, 32 markers); fine for 12 v 12, raise them if battles get bigger.
- 180-degree turns always rotate the same way (no preference in the design).

### What S3 added (combat rules)
- **Tick order:** the header of `src/sim/sim.ts` is the specification: EFFECTS, VISION, TARGETING, MOVEMENT (evade, heal, fall back, engaged, advance), FIRING, PROJECTILES (landing damage), DEATHS (kill credit, pending XP), XP banking, END CHECK. Decisions are listed in `02-gameplay.md` "Combat rules as built (S3)".
- **New modules:** `src/sim/combat.ts` (unit centres, weapon slot, `canAttackFrom`, flight time, Lead offset, `planAttack` with seeded scatter, splash falloff, known landing markers, shield cover), `src/sim/targeting.ts` (taunt, preferences, artillery clump scoring, heal target), `findEscape` in `pathfind.ts` (bounded Dijkstra for evading).
- **Types and data:** 11 new stat keys for S6 upgrades (salvo, flightBp, splash, scatter, plantTicks, leadBp, moveFireBp, evadeDelay, tauntRange, shield, heal); `UnitDef` gains prefers, targeting, tauntRange, shield, shieldRadius, heal; weapon kinds gain scatter; new tuning in `src/data/combat.ts`. `UnitState` gains plant, cooldowns, shield pool, heal target, kills, xp, pendingXp. New events `shield` and `xp`; `SimResult.outcomes` (alive, hp, kills, banked XP per unit) for the match loop.
- **Tests:** unit tests for each helper module plus `tests/combat-rules.test.ts` (damage and armour, cooldowns, minimum range, plant, landing and splash, evade by stance, shield, heal, taunt, Defensive leash, XP, the worked checks, 20-seed full-length determinism). `npm test` has 304 tests (about 12 s). Golden hashes regenerated; `npm run test:browser` matches in Chromium (Firefox and WebKit still not installed).
- **`npm run battle:stats [n]`** simulates n scripted 12 v 12 battles twice each, fails if any differ, and prints battle length and outcome statistics (100 seeds take about 35 s).

### Results against the S3 finish line
- Worked checks in `02-gameplay.md` hold: a lone Zippy loses to a lone Boomer and to a lone Stompy; four Zippies or three Pips beat a Boomer; Bruno and Shelly beat four Zippies.
- Gap: **artillery loses to Bruno 1 v 1** because Bruno dodges every shell (see `07-open-questions.md`, combat model 3). Not tuned; needs a decision.
- 12 v 12 over 100 seeds (1800 ticks) is deterministic (`npm run battle:stats`). Battle length: median about 30 s, 10% under 19 s, 10% time out at 90 s; about 40% fall in the 30-60 s target (see `07-open-questions.md`, combat model 4).

### Notes for S4 (replay renderer)
- Render from events only. `move` gives step timing (interpolate by `progressBp` and `arriveTick`); `fire` is also the landing marker (`toMilliX/Y`, `landTick`, `splashRadiusMilli`; draw markers for weapons other than `mg`); `land`, `damage` (with `splash`), `heal`, `shield` (absorbed, pool left), `die`, `xp`, `target`, `face`, `effect`, `end`.
- Positions in `fire`/`land` are millitiles; a block's centre is `(x + 1) * 1000`.
- Bruno fires three missiles in one tick; MG shots take 0-2 ticks.
- A unit evading mid-hold emits ordinary `move` events.

### What S2 added (sim core)
- **Conventions:** `src/sim/fixed.ts` (ticks, millitiles, basis points, `isqrt`, `divFloor`, `mulBp`). Speeds are millitiles per tick (tiles/s x 50).
- **Types:** `src/sim/types.ts` now holds `SimInput`, `SimState`, `UnitState`, `Projectile`, `SimEvent`, `SimResult`, the stat and effect types and `SimContext`.
- **Core:** `src/sim/sim.ts` with `createBattle`, `step`, `simulate`. **The tick order is the header comment of that file**: effects, vision, targeting, movement, firing (S3), projectiles, deaths, end check. Units act in id order.
- **Modules:** `pathfind.ts` (A* for 2x2 blocks, eight directions, slope cost, unit blocking, best-effort when blocked), `vision.ts` (symmetric line of sight, sight radius with height, shared team vision, high-ground range), `hash.ts` (generic canonical FNV-1a over the whole state; throws on floats or undefined), `effects.ts` (stat computation, validation), `rules.ts` (`DEFAULT_RULES`), `scenario.ts` (`scriptedBattle(seed)` for tests and debug pages).
- **Data:** `src/data/units.ts` (roster and weapon kinds), `src/data/combat.ts` (tuning), `src/data/effects.ts` (Wrecked).
- **What units do so far:** target the nearest visible enemy, walk toward the nearest enemy, stop when the target is in range (and in line of sight for direct-fire weapons), face it. Nothing fires yet, so every battle ends as a draw on the tick cap.
- **Determinism:** `npm test` locks 40 scripted 12 v 12 battles to golden hashes; `npm run test:browser` runs the same battles in Chromium against the Node hashes; `npm run golden:update` regenerates the lock after a deliberate rule change.

### Notes for S3 (combat rules, done)
- Add the FIRING phase and the landing damage at the two places marked `[S3]` in `sim.ts`; extend TARGETING and MOVEMENT in place (preferences, taunt, stance, evade, plant, leash). Keep the phase order and update the header comment when rules are added.
- Build a `ShotPlan` per attack, call `runHooks(shooter, 'onFire', plan)`, then `spawnProjectile` for each shot. Resolve landing damage through `damage()` so the modify and on-damage hooks run. The pipeline, kill credit and end-of-tick deaths already exist.
- New per-unit state (cooldowns, plant timer, pending XP, shield) goes on `UnitState` as integers; the hash picks it up automatically. New tunable stats (attack interval, flight time, splash radius, plant time, evade delay) are new `StatKey`s with a base value in `baseStats()`.
- Shield, heal and taunt can be effects on Shelly, Patch and Bruno (given to every unit of that kind in `createBattle`) rather than special cases in the loop.
- Range checks use the unit's logical tile (it changes on arrival, not mid-step). `Projectile` positions are in millitiles; a block's centre is `(x + 1) * 1000`.
- `tests/sim-core.test.ts` and `tests/sim-hooks.test.ts` pin the tick order, the damage pipeline and every hook; tests there that assert "nothing deals damage" or "timeout draw" will need updating once units fire.
- `npm test` has 222 tests. Firefox and WebKit are still not installed in the cloud container, so the browser check is Chromium only.
- Regenerate the golden hashes when rules change (`npm run golden:update`) and say so in the commit.
- Movement has no separation or formation logic: units queue behind allies and wait 5 ticks when blocked. Check how this looks once units fight.

### What S1 built
- **Scaffold:** Vite, TypeScript strict (with `noUncheckedIndexedAccess`), Three.js 0.187, Vitest. `npm run dev`, `npm run build`, `npm test` (46 tests).
- **Sim (`src/sim/`, whole numbers only):** `types.ts` (Side, Facing, UnitKind, HeightMap, helpers), `prng.ts` (`createPrng`: mulberry32 with `nextU32`, `int`, `range`), `terrain.ts` (`generateTerrain`, `validateTerrain`, `hashHeightMap`). Tuning in `src/data/terrain.ts`.
- **Terrain:** 36 x 24 tiles, heights 0..5 (hills only), all 8 neighbours differ by at most 1, no 1x1 orphan tiles, 4-wide midline corridor, fairness checks, deterministic re-rolls (about 0.1 per seed). About 40% flat ground.
- **Render (`src/render/`):** `layout.ts` (world layout and the yaw convention every module shares; TILE_SIZE 0.5, STEP_HEIGHT 0.2), `board.ts` (merged-geometry stepped board, baked cel shading, team tint, river, outlines), `camera.ts` (setup: arc-clamped orbit behind the active side; replay: six preset views, four corners and two sides), `sprites.ts` and `units.ts` (procedural cel-shaded units, billboard frame choice, blob shadow, colour-blind base marker, idle bob).
- **App:** `src/main.ts` plus `src/ui/debug.ts` (seed, side, camera mode, replay view arrows, spawn controls). Preview pages: `preview/board.html`, `preview/units.html`, `preview/camera.html`.
- **Determinism evidence:** `spikes/determinism/` (integer sim loop, Node vs Chromium, 50 seeds match) and the S1 milestone check (terrain hashes for 200 seeds match between Node and Chromium). Firefox and WebKit are not installed in the cloud container.

### Decisions made during S1 (all recorded in the design docs)
Whole numbers only in the sim; board 36 x 24 tiles with small tiles; hills 0..5, no pits; no 1x1 orphan tiles; units occupy 2x2 tiles; all tile-based numbers doubled for the finer grid; replay camera swings between four corner and two side views; laptop first; hot-seat first.

### Notes carried from S1
- **2x2 footprint:** a unit's position is the lowest-x, lowest-y tile of its block; it stands at the highest tile under it. Pathfinding, occupancy and blocking must work on 2x2 blocks.
- **Ranges and speeds** in `02-gameplay.md` are already doubled for the fine grid. Long range on a 24-deep board is strong (Stompy reaches 18); check the balance in S3.
- **Browser determinism test pattern:** start the Vite dev server and `page.evaluate(() => import('/src/sim/...ts'))` in Playwright Chromium, then compare with Node results (see the spike README for the global-Playwright `createRequire` trick).
- `terrain.ts` has a diagnostic `lastGenerationRerolls()` with module state; harmless, but do not copy that pattern into sim state.

### Follow-ups for later sessions (not blockers)
- **S4 (done):** units sit at the centre of their 2x2 block and move with interpolated positions (`setPose`).
- **S4/S9:** the replay preset distances and setup default distance were tuned by eye at 1366x768 and 1920x1080; rechecked in S4 with real battles: the default side view shows the whole board and every unit at both sizes, with the HUD bars clear of the board centre. In setup, the arc-edge side view crops the near units at the default zoom.
- **S8:** height tint, team tint and river are first-pass values; the art pass should revisit them.

## Sessions
Each session starts from `main` (cloud sessions clone the default branch), works on its own `claude/<topic>` branch, and ends with the branch merged to `main` once Aidan approves. Do not start the next session until the previous milestone is on `main`.

| Session | Milestone | Director | Sub-agents | Depends on |
|---|---|---|---|---|
| S1 | M0 Board, terrain, camera, placeholder units (+ determinism spike) | Opus | Sonnet, Haiku for scaffold config | design docs on `main` |
| S2 | M1a Sim core | **Fable** | Sonnet | S1 |
| S3 | M1b Combat rules | **Fable** | Sonnet | S2 |
| S4 | M1c Battle replay renderer | Opus | Sonnet | S3 |
| S5 | M2 Hot-seat match loop (**first playable**) | Opus | Sonnet, Haiku for data | S4 |
| S6 | M4a Upgrade mechanics in the sim | **Fable** | Sonnet | S3 (can run before or after S5) |
| S7 | M4b Progression loop and UI | Opus | Sonnet, Haiku for data | S5, S6 |
| S8 | M5 Polish and deploy (**first release**) | Opus | Sonnet, Haiku | all |
| S8b | M5b Bigger board (72 x 48) and battle pacing (~90 s) | Opus | Sonnet, Haiku | S8 |
| S9 (later) | M3 Two-device networked mode | **Fable** | Sonnet | S8b |
| V1 | Visual v2: Environment | Opus | Sonnet | S8b |
| V2 | Visual v2: Unit models | Opus | Sonnet | S8b |
| V4 | Visual v2: Landscape props | Opus | Sonnet, Haiku for sprite-atlas drawing | V1 |
| V3 | Visual v2: Polish and switch-over | Opus | Sonnet | V1, V2, V4 |

Visual v2 (3D unit meshes, Valley and Golden Hour themes, landscape props) runs as its own sessions V1-V4, render only and behind `?style=v2`: see `10-visual-v2-handover.md`, which is the source of detail. S8b is merged, so V1 (environment) and V2 (unit models) can start now, in parallel with each other and with S9, because the three touch different files (ownership in the V sections below). V4 (destructible landscape props) follows V1; V3 (polish and switch-over) comes after V1, V2 and V4.

S2 and S3 can be one Fable session if it stays manageable; they are split so each has a clear finish line and the session does not run out of context mid-design.

### S1 - M0 (Opus)
Tasks T1-T6 exactly as in `08-build-workflow.md`, plus one throwaway spike in `spikes/` (not shipped):
- **T7 Determinism spike (Sonnet):** run a small integer-only simulation loop (PRNG, integer sqrt, sorted iteration) in Node and in Playwright Chromium, compare hashes. Confirms the test harness S2 will reuse.

### S2 - M1a Sim core (Fable)
Director designs and writes before any sub-agent starts:
- `src/sim/fixed.ts` conventions (whole numbers only, see D2), `src/sim/types.ts` for `SimInput`, `SimState`, `UnitState`, `Projectile`, `SimEvent`.
- `simulate(input: SimInput): SimResult` and `step(state: SimState): SimEvent[]`, `hashState(state): number`. The replay renders the event list from `simulate`, so the result is known before playback starts.
- An **effects/modifier hook layer** (stat modifiers, on-fire, on-hit, on-land, on-damage-taken, periodic) so M4a upgrades plug in without editing the core loop.

Sonnet tasks (parallel where files differ): fixed-point helpers and integer sqrt; A* on the height grid with slope cost and unit blocking; line of sight and shared team vision (used for targeting only, not drawn); unit data transcription into `src/data/units.ts` (Haiku acceptable); state hashing; determinism test harness (Node + Chromium, golden hashes).

Done when: two scripted squads walk toward each other and stop at range; replay gives identical hashes in Node and Chromium; no floats in sim state.

### S3 - M1b Combat rules (Fable)
Director fixes the **order of resolution inside one tick** in a doc comment and test before sub-agents start (e.g. vision, targeting, movement and evade, firing, projectile landing, damage, deaths, XP banking, end check).

Sonnet tasks: weapons and cooldowns with min range and high-ground range; projectiles with flight time, scatter and Lead prediction; landing markers as events; evade rule by stance; targeting preferences and Bruno taunt; Shelly shield and Patch heal; splash falloff and armour; pending kill XP; 90 s cap and HP tiebreak.

Done when: scenario tests reproduce the worked checks in `02-gameplay.md`; a 12 v 12 battle is deterministic over 100 seeds; battles end in the 30-60 s target range with the placeholder roster (or the gap is reported).

### S4 - M1c Battle replay (Opus)
Renderer consumes `SimEvent[]` only. Camera in replay mode (six preset views: four corners and two sides, swing keys, reset key). No fog of war drawn. Tasks: unit movement interpolation and facing; projectile arcs and landing markers; hit flash, damage numbers, death puff; health bars; play/pause, 1x/2x, restart, skip with keyboard shortcuts; frame-rate check at 1366 x 768 and 1920 x 1080 with 24 units.

### S5 - M2 Hot-seat match loop (Opus)
`src/game/` phase state machine (Title, Setup first player, Hand-over, Setup second player, Battle replay, Results, Upgrade, Match end), setup order alternating each round, economy (supply, deployment cap, upkeep, repair fee, income), garage (20 / 12), Wrecked state, placement UI for mouse and keyboard (tray, drag or click-to-place, stance picker, shortcuts), hand-over cover screen, results screen with "watch again", match end, `localStorage` save after each phase. Economy numbers in `src/data/economy.ts`.

Done when: two people can play a full match on one laptop from title to match end.

### S6 - M4a Upgrade mechanics (Fable)
Implement every upgrade from `04-progression.md` through the hook layer, with a test per upgrade and tests for the mutual-exclusion guard rails. Upgrade definitions in `src/data/upgrades.ts`.

### S7 - M4b Progression loop (Opus)
XP thresholds and level-ups at round end, offer of 3 cards per level-up chosen during each player's own setup turn, buying and saving offers, upkeep scaling, card UI, unit names and titles.

### S8 - M5 Polish (Opus) - done
Sprite art pass, Wrecked visuals, audio with click-to-enable, results and match-end screens, colour-blind base markers, GitHub Pages workflow, tuning pass.

### S8b - M5b Bigger board and battle pacing (Opus)
Decided by Aidan after S8 (`07-open-questions.md`): the board grows to **72 x 48 tiles** (halves 72 x 24) with units still 2x2 tiles, battles should resolve around **90 s**, and the **HP tiebreak goes** (a long safety cap, placeholder 300 s, ends in a draw). Its own session: it touches the terrain generator, the sim's end rule and constants, pathfinding cost, the camera, rendering cost and tuning, and every golden hash changes, so it should not share context with other work. Opus is enough: no new sim mechanics, but determinism must be re-verified (golden hashes, `npm run test:browser`).

**What a bigger board changes, and the starting position for each number.** All tile-based numbers describe how units relate to each other, and units keep their size, so they stay in tiles unless a measurement says otherwise:
- **Ranges and sight stay** (MG 4-6, Bruno 8, Sparky 10, Boomer 16, Stompy 18; sight = range + 2; high-ground bonuses). Relative to the board they halve: artillery no longer reaches most of the enemy half from the start, so positioning and the approach matter more, which is the point. Watch for artillery that never fires before the brawl; if so, raise artillery range (not the others) by a few tiles.
- **Splash, minimum ranges, evade search radius (4), Defensive leash (4), Squad Spirit / Earthquake / Reactive Armour radii stay:** they are about units near each other.
- **Speeds stay at first.** Starting distances double (front lines start about 24-48 tiles apart instead of 12-24): Zippy (6.4 tiles/s) closes in about 4-8 s, Stompy (1.2) needs 20-40 s to walk to the midline. That alone adds most of the time towards 90 s. Measure time to first contact; if slow units are still walking after ~30 s while the fight is over, raise the slowest speeds (Stompy, Boomer, Bruno, Shelly) by about 25%, not everyone's.
- **HP and damage:** keep S8's numbers; after the board change, tune towards the 90 s median with HP first (as in S8), damage second.
- **Stalemates without a tiebreak:** units already advance towards the nearest enemy without vision, but **Defensive** units stay within 4 tiles of their start, so two Defensive squads out of range would sit until the safety cap (a draw). Needs a rule, for example: Defensive units advance like Balanced ones once no enemy has been in range of any ally for N seconds (director to design and record it). Count draws at the safety cap in `battle:stats`; the target is close to zero.
- **Results and economy:** a draw at the safety cap uses the existing draw rules (income `incomeDraw`, no battle damage). The S8 match-length finding (75% battle damage rounding a lone 1-cost survivor to 0) is a separate economy question; do not mix it in.

**Tasks (director writes the constants and interfaces first):**
1. **Board constants:** width and height come from one place in `src/data/terrain.ts`; find every hard-coded 36, 24, 12 and 18 outside tests (render layout, camera presets, placement halves, scripted battles in `src/sim/scenario.ts`, scripts) and route them through the map's width and height.
2. **Terrain generator** at 72 x 48: keep the rules (heights 0..5, neighbour difference at most 1, no 1x1 orphans, connectivity, 2-wide corridors, fairness re-rolls) but scale feature sizes up so hills stay broad rather than noisy; re-check the 1000-seed generator tests and how long generation takes.
3. **Sim end rule:** remove the HP tiebreak; `maxTicks` becomes the safety cap (6000 ticks = 300 s placeholder in `src/data/combat.ts`) and ends in a draw (`endReason: 'timeout'`, winner `'draw'`); the Defensive anti-stalemate rule; update the tick-order header and `02-gameplay.md` "Combat rules as built". Regenerate golden hashes; Chromium must still match Node.
4. **Performance:** pathfinding on 4x the tiles with 24 units (A* and the escape search), `battle:stats` run time, terrain mesh with 3456 columns (merge geometry if needed), `npm run replay:fps` at both sizes.
5. **Camera and placement:** the default setup and replay views must show the whole board with units still readable at 1366 x 768 (units look half as big at a whole-board view): retune preset distances and zoom limits, consider letting setup pan along the player's half; check the card tray and message line still sit clear of the board.
6. **Replay:** longer battles: add a 4x speed (S cycles 1x / 2x / 4x), check the effect pools, scrub bar and result banner for a draw at the safety cap.
7. **Save format:** an in-progress match from before S8b would regenerate a different board: bump the save version and refuse (or restart) old saves.
8. **Tuning pass towards ~90 s:** extend `battle:stats` to report time to first contact and draws at the safety cap; aim for a median of about 80-100 s over 100 random 12 v 12 battles and over scripted 4-8 unit matches; ask Aidan before changing anything beyond speed of the slowest units, artillery range and HP.
9. **Docs:** board size everywhere (`00`, `01`, `02`, `03`, `06`, `08` history notes can stay), the end rule, the numbers that changed.

Done when: a full hot-seat match plays on the 72 x 48 board at both laptop sizes with no errors, the median battle is close to 90 s with almost no draws at the safety cap, determinism holds in Node and Chromium, and frame rate is no worse than S4's floor on the software renderer.

### S9 - M3 Two-device mode (Fable, after the first release) - merged (PR #17) and real-device tested, see "What S9 added"
As in `05-networking.md`: SDP codec and QR pairing, peer connection, phase-validated protocol, commit-reveal, hash exchange and desync fallback, reconnect. Starts with a QR/SDP size spike. Requires real-device testing by Aidan.

### V1 - Visual v2 environment (Opus) - built, see "What V1 and V2 added"
Lit board, sky, fog, sun and hemisphere light with shadows, ground plane, distant hills and scenery around the board, in the two themes (Valley, Golden Hour) picked by `themeForSeed`.
Owns `src/render/environment.ts`, `src/render/board.ts`, `src/data/themes.ts` and the renderer setup in `src/app/app.ts` and `src/debug-main.ts`. Does not touch `src/sim/` or golden hashes. Detail, tasks and done-when: `10-visual-v2-handover.md`, "V1 - Environment".

### V2 - Visual v2 unit models (Opus) - built, see "What V1 and V2 added"
Real 3D low-poly meshes for the eight units, with outlines, animated parts, Wrecked looks and model portraits, inside today's `UnitLayer` interface and a draw-call budget.
Owns `src/render/models/`, the inside of `src/render/units.ts` and the portrait renderer. Does not touch `src/sim/` or golden hashes. Detail: `10-visual-v2-handover.md`, "V2 - Unit models".

### V4 - Visual v2 landscape props (Opus)
Small destructible sprite props (houses, trees, rocks) on the playing area, destroyed by blasts and run-overs read from the replay timeline, rubble kept for the rest of the match.
Owns the prop layer (new render module), `src/data/props.ts` and the optional `MatchState.propsDestroyed` field. Does not touch `src/sim/` or golden hashes. Detail: `10-visual-v2-handover.md`, "V4 - Landscape props" and "Landscape props".

### V3 - Visual v2 polish and switch-over (Opus)
Optional turret aiming, explosion restyle for the lit scene, then (on Aidan's approval) v2 becomes the default and the flag and unit sprite code go.
Runs last, after V1, V2 and V4; touches the files those sessions own plus `01-visual-design.md`. Does not touch `src/sim/` or golden hashes. Detail: `10-visual-v2-handover.md`, "V3 - Polish and switch-over".

## Decisions needed before the sessions that use them
From `07-open-questions.md`. Recommended answers in brackets; Aidan to confirm.

| # | Decision | Needed by | Recommendation |
|---|---|---|---|
| D1 | Board size (19), one unit per tile (20) | S1 | Settled: 36 x 24 tiles, heights 0..5, no pits. units occupy 2x2 tiles, tile-based numbers doubled |
| D2 | Determinism approach (27) | S2 | **Settled: whole numbers only** (see `07-open-questions.md` Decided). |
| D3 | Prototype art (24) | S1 | Procedural layered placeholders until S8 |
| D4 | Battle cap (21) | S3 | Keep 90 s |
| D5 | Economy structure (12, 14, 15) | S5 | Loss at "below cheapest deployable unit"; offers can be saved; garage full means discard with no refund |
| D6 | Terrain midline (17) and halves (18) | S1 | Decorative river on the midline; same size and height range per half |
| D8 | Placement controls (23) | S5 | Click-select then click-tile, drag as an extra; keyboard shortcuts for Ready, stance cycle, undo |
| D9 | Hosting (28), reload survival (29) | S5 | GitHub Pages; survive reload via `localStorage` save after each phase |
| D10 | Unit outline colour: navy `#1d2342` vs dark grey `#2a2c31` (`10-visual-v2-handover.md`) | V2 | Dark grey by default; Aidan picks from the V2 preview (`?outline=navy\|grey`) and the pick is recorded in 10 |
| D11 | Golden Hour readability: teal reads green under the warm light, and orange autumn trees compete with the Orange team | V1 / V4 | Per 10: a little emissive or a per-theme team-colour boost (lit teal within about 15 degrees of `#2fc4c4`); autumn props toward yellow, red and brown, small and flat |

Settled: hot-seat first (D7 hidden placement is the hand-over screen), laptop first, setup camera locked to the active player's arc, replay camera swings between four corner and two side views, no fog of war in the replay.

## Kickoff prompts
Paste into a new session with the named model selected.

**S1 (Opus):**
> Read CLAUDE.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then run session S1 (Milestone M0 plus spike T7). You are the director. Sub-agents run on Sonnet (Haiku for mechanical tasks only). Verify each result, commit and push to a `claude/` branch, and report the spike result.

**S2, S3, S6, S9 (Fable):** (if S1 has not been merged to `main` yet, start S2 from branch `claude/wizardly-davinci-e54my9`)
> Read CLAUDE.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then run session S<n>. You are the director on Fable. Design and write the interfaces and the tick-order or protocol rules yourself before spawning anything. Sub-agents run on Sonnet (Haiku for mechanical tasks only), never Opus or Fable. Verify every diff, run the determinism tests, commit and push to a `claude/` branch.

**S9 (Fable), latest handover after S8b:**
> Read CLAUDE.md, docs/05-networking.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then run session S9 (two-device mode). Work from main on a new claude/ branch. You are the director on Fable. Start from the S9 section, "Notes for S9" and "What S8b added" (72 x 48 board, safety cap 6000 ticks ending in a draw, hit-based Defensive release, save version 3). Begin with the QR/SDP size spike and report its result before building the rest. Design and write the protocol, message types and phase rules yourself before spawning anything. Sub-agents run on Sonnet (Haiku for mechanical tasks only), never Opus or Fable. Hot-seat must keep working unchanged. Ask me before changing any game rule or tuning number. Verify every diff, run npm test, npm run build, npm run test:browser and the determinism tests, take Playwright screenshots at 1366x768 and 1920x1080, then commit and push to that branch. List what needs real-device testing by me.

**S9 continue (Opus), after the pause on 2026-12-07 (used; S9 is built):**
> Read CLAUDE.md, docs/05-networking.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then continue session S9 from the "S9 in progress (handoff, 2026-12-07)" section. Check out branch claude/great-pasteur-xakk5y (not main) and keep working on it. You are the director on Opus. Sub-agents run on Sonnet (Haiku for mechanical tasks only), never Opus or Fable. The protocol is designed and written (src/net/protocol.ts header, src/net/session.ts): do not redesign it; work through the numbered "NOT done or NOT verified yet" list in order, starting with the two-page end-to-end script and the session tests, and fix what they find. Hot-seat must keep working unchanged. Ask me before changing any game rule or tuning number. Verify every diff, run npm test, npm run build, npm run test:browser, take Playwright screenshots at 1366x768 and 1920x1080, update the docs, then commit and push to that branch. List what needs real-device testing by me.

**S8b continue (Opus), after the pause on 2026-12-07 (used; S8b is done):**
> Read CLAUDE.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then continue session S8b from the "S8b in progress (handoff, 2026-12-07)" section. Check out branch claude/great-brahmagupta-5p94tq (not main) and keep working on it. You are the director on Opus. Sub-agents run on Sonnet (Haiku for mechanical tasks only), never Opus or Fable. First review the unreviewed WIP commit a96ca55 (pathfinding speed-up and camera retune) and finish it, then work through the remaining tasks in order. Ask me before tuning anything beyond the numbers the S8b section names. Verify each result (read the diff, run npm test, npm run build, npm run test:browser, npm run battle:stats, and Playwright screenshots at 1366x768 and 1920x1080), commit and push to that branch.

**S8b (Opus):**
> Read CLAUDE.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then run session S8b (bigger board and battle pacing). You are the director on Opus. Sub-agents run on Sonnet (Haiku for mechanical tasks only), never Opus or Fable. Start from the S8b section and the "Findings for Aidan (after the S8 tuning)" in docs/09-implementation-plan.md. Write the board constants, the end rule and the Defensive anti-stalemate rule yourself before spawning anything, and ask me before tuning anything beyond the numbers the S8b section names. Verify each result (read the diff, run npm test, npm run build, npm run test:browser, npm run battle:stats, and Playwright screenshots at 1366x768 and 1920x1080), commit and push to a claude/ branch.

**V1 (Opus), visual v2 environment:**
> Read CLAUDE.md, docs/08-build-workflow.md, docs/09-implementation-plan.md and docs/10-visual-v2-handover.md, then run session V1 (section "V1 - Environment" in docs/10, including the dated note checked against main). Work from main on a new claude/ branch. You are the director on Opus. Everything goes behind ?style=v2; the old look stays the default. Stay inside the files V1 owns (docs/09, "V1 - Visual v2 environment"); do not touch src/sim/ or golden hashes, and do not change the decisions in docs/10. Write src/data/themes.ts, themeForSeed and the createEnvironment interface yourself before spawning anything. Sub-agents run on Sonnet (Haiku for mechanical tasks only), never Opus or Fable. Include the Golden Hour teal fix and its hue check. Verify every diff, then finish with the checks in the done-when: npm test, npm run build, npm run replay:fps, and Playwright screenshots of both themes in setup and replay at 1366x768 and 1920x1080. Update the docs, commit and push to that branch.

**V2 (Opus), visual v2 unit models:**
> Read CLAUDE.md, docs/08-build-workflow.md, docs/09-implementation-plan.md and docs/10-visual-v2-handover.md, then run session V2 (section "V2 - Unit models" in docs/10). Work from main on a new claude/ branch. You are the director on Opus. Everything goes behind ?style=v2; the old look stays the default. Stay inside the files V2 owns (docs/09, "V2 - Visual v2 unit models"); do not touch src/sim/ or golden hashes, and do not change the decisions in docs/10. Write src/render/models/types.ts and the shared kit interface yourself before spawning anything; then two unit builders per Sonnet sub-agent, ported from docs/mockups/visual-v2.html. Sub-agents run on Sonnet (Haiku for mechanical tasks only), never Opus or Fable. Hold the draw-call budget (check renderer.info.render.calls). Show me the navy and dark grey outline preview side by side so I can pick. Verify every diff and screenshot each model, then finish with the checks in the done-when: npm test, npm run build, npm run replay:fps, and Playwright screenshots of setup and replay at 1366x768 and 1920x1080. Update the docs, commit and push to that branch.

**V4 (Opus), visual v2 landscape props (after V1 is on main):**
> Read CLAUDE.md, docs/08-build-workflow.md, docs/09-implementation-plan.md and docs/10-visual-v2-handover.md, then run session V4 (sections "V4 - Landscape props" and "Landscape props" in docs/10). Work from main on a new claude/ branch. You are the director on Opus. Everything goes behind ?style=v2. Stay inside the files V4 owns (docs/09, "V4 - Visual v2 landscape props"); do not touch src/sim/ or golden hashes, and do not change the decisions in docs/10. Write src/data/props.ts, the createPropLayer interface and the pure propDestroyTicks function yourself before spawning anything. MatchState.propsDestroyed is optional and render only: never sent, never hashed, missing means none (see "Notes for S9" in docs/09). Sub-agents run on Sonnet (Haiku for the sprite-atlas drawing and other mechanical tasks), never Opus or Fable. Verify every diff, including scrub and skip correctness and save/reload with rubble, then finish with the checks in the done-when: npm test, npm run build, npm run replay:fps, and Playwright screenshots of both themes at 1366x768 and 1920x1080. Update the docs, commit and push to that branch.

**S4, S5, S7, S8 (Opus):**
> Read CLAUDE.md, docs/08-build-workflow.md and docs/09-implementation-plan.md, then run session S<n>. You are the director on Opus. Sub-agents run on Sonnet (Haiku for mechanical tasks only). Verify each result, commit and push to a `claude/` branch.
