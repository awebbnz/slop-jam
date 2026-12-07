# 05 - Networking

> **Built in S9 (two-device mode).** Hot-seat on one laptop stays the main mode; two-device play is an extra choice on the title screen ("Two devices (same Wi-Fi)": "Host a game" / "Join a game"). This document describes the design as built. The code is the source of truth for details: the header comment of `src/net/protocol.ts` (messages and phase rules) and `src/net/session.ts` (the state machine). Decisions that differ from the original plan are listed in `07-open-questions.md` ("Decided during S9") for Aidan to confirm.

## Goals
Two devices on the same local network play head-to-head with **no server and no accounts**. The game is hosted as a static site (GitHub Pages).

## Transport: WebRTC data channel
- One reliable, ordered `RTCDataChannel` between the two browsers (`src/net/transport.ts`).
- No STUN or TURN servers: LAN only, host ICE candidates only. Browsers may hide local IPs behind mDNS (`<uuid>.local`) names; both forms work.
- Can fail on networks with client isolation (guest Wi-Fi, some offices). Fallback: a hotspot from one phone.

## Pairing without a signalling server (built in S9)
WebRTC needs an offer and an answer exchanged out of band. Each device shows its part as a **QR code** and as copyable text; the other device scans it with the camera or pastes it.

**Compact codes instead of a compressed SDP** (spike result, `spikes/sdp-qr/`): a full LAN-only data-channel SDP is 560-590 characters and deflate barely helps (535-570). Almost all of it is the same in every session, so a code carries only what differs: the ICE ufrag and password, the DTLS fingerprint and up to four host candidates (`src/net/sdp-codec.ts`). Each device rebuilds a full SDP from a fixed template. A code is **95-111 characters** (QR version 5-7). The host's QR holds a **join link** (`<page>#j=<code>`, 133-149 characters, version 6-8), so a phone's camera app can open the game and land straight in the guest's wizard. One QR each way; no multi-part QR.

Steps:
1. Host: "Host a game" makes the offer and shows its QR, the join link and the code.
2. Guest: "Join a game" (or the join link) scans or pastes the host's code, makes the answer and shows its QR and code.
3. Host scans or pastes the answer; the channel opens and both leave the wizard.

Notes:
- The camera needs **https** (GitHub Pages) or localhost. Scanning uses `BarcodeDetector` where it can read QR codes and falls back to `jsqr` (`src/ui/qr.ts`). The QR libraries load only when the wizard opens, so the hot-seat bundle does not carry them.
- An answer that arrives late (75 s in the spike) still connects.
- Only proven Chromium to Chromium in the cloud container; other browser pairs need real-device testing.

## Model: same reducer, only inputs travel
- The host is side A (Orange), the guest side B (Teal).
- Both devices hold the same `MatchState` and advance it with the **hot-seat reducer** (`src/game/match.ts`), through `resolveNetRound` and `advanceNetRound` in `session.ts`. So the rules cannot drift between the two modes.
- Only inputs travel: the match seed and settings, each player's setup once per round, and "next" presses. The terrain is regenerated from the seed, and each device simulates the battle itself.
- **Setups are simultaneous:** each player sets up their own half on their own screen; there is no hand-over screen in two-device mode.
- **Unit ids:** both players recruit at the same time, so side A takes odd ids and side B even ids (`allocateNetUnitId`). Hot-seat id allocation is unchanged.

## Message protocol (JSON, versioned)
`PROTOCOL_VERSION` 1. Every message has a type `t`. All are validated by `parseMessage` (`src/net/validate.ts`) before the session sees them.

| Message | Direction | Content |
|---|---|---|
| `hello` | both | protocol version, rules fingerprint (hash of every data table, save and protocol version), nickname. First message on every opened channel. |
| `start` | host -> guest | match id, seed, settings, both names |
| `sync` | host -> guest | match id, stage and the host's whole shared state; the guest adopts it. Sent on reconnect, and after a desync. |
| `commit` | both | round, `sha256(canonical JSON of {draft, nonce})`. Sent when the player presses Ready: **Ready is final**, as in hot-seat (no unready). |
| `reveal` | both | round, the draft (placements, stances, recruits, purchases) and the nonce. Sent only once a device holds both commits. |
| `result` | both | round, the battle's final hash, ticks, winner, its checkpoint hashes, and the hash of the resolved `MatchState` |
| `next` | both | round: the player left the results screen |
| `rematch` / `leave` | both | lifecycle |
| `ping` / `pong` | both | liveness, every 2 s |
| `error` | both | a protocol violation or version mismatch; the session ends |

**Phase rules.** A message is accepted only in the stage and round it belongs to; anything else is a violation (`error` is sent and the session stops). `ping`, `pong`, `leave` and `error` are accepted any time. A revealed draft is checked against its commit and against the rules (`validateDraft` rebuilds it through `src/game/rules.ts`); a draft that breaks them ends the session.

## Deterministic simulation
- Combat is a pure function of its inputs; both devices run it independently, so only inputs are sent, not frames. Bandwidth is tiny and there is no mid-battle lag.
- Determinism rules: fixed timestep, stable iteration order (sorted by unit id), seeded PRNG (mulberry32), and **whole numbers only in the simulation.** Every value in sim state is an integer: positions as tile coordinates plus integer sub-tile progress (1/1000 tile), HP and damage as integers, percentages and multipliers as integer basis points (10000 = 100%), times in ticks. Distances use grid metrics or an integer square root, never `Math.sqrt`. Division rounds down explicitly. No `Math.random`, no trig or other transcendental functions, no floats in anything that is hashed. Floats are fine in `src/render/` and `src/ui/`.
- **Desync detection:** instead of exchanging a hash every 100 ticks during playback, each device sends one `result` per round with the battle's checkpoint hashes and the hash of the resolved match state. If the state hashes differ, the host sends `sync` with its resolved state and the guest adopts it (**host-authoritative fallback**). The chip tells both players; the guest's replay is the one its own device computed. The first differing checkpoint is recorded, to locate the bug.
- **Render-only fields** of `MatchState` (for visual v2 props, `propsDestroyed`) are left out of the state hash and out of `sync`: each device derives them from its own battle events.

## Fairness and cheating
- Commit-reveal prevents seeing the opponent's setup before committing. The game is cooperative-trust LAN play; we do not defend against a determined modified client.
- The host is the tiebreaker for disputes (the desync fallback).

## Reconnect (built in S9)
- Each device keeps a snapshot of the session in `sessionStorage` (`src/app/net-play.ts`): role, names and the shared state at the start of the current stage, plus the setup being edited. A reload or a dropped channel shows "Connection lost" with **Pair again** and **Leave match**.
- Pairing again runs the same wizard. On every opened channel both devices clear the unfinished exchange of the current stage and send `hello`; the host then sends `start` (no match yet) or `sync` (its current state, which the guest adopts). So both restart the host's current stage: a setup is locked in again, a results screen is left again. The setup being edited is kept if it is still legal.
- **No 60 s forfeit** (deviation from the first plan, for Aidan to confirm): with hand pairing nobody can enforce a deadline, so the choice stays with the players.
- Liveness: pings every 2 s; after 7 s of silence the chip shows "No answer from <name>..." (a display only; WebRTC itself reports a closed channel).
