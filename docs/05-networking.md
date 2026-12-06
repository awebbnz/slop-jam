# 05 - Networking

> **Deferred.** The first release is hot-seat on one laptop and has no networking. This document is kept for a later two-device mode. The determinism rules below still apply to the simulation now, because they make replays exact and keep the later mode possible.

## Goals
Two devices on the same local network play head-to-head with **no server and no accounts**. The game is hosted as a static site.

## Transport: WebRTC data channel
- One reliable, ordered `RTCDataChannel` between the two browsers.
- No STUN/TURN servers: LAN-only, using host ICE candidates. (Optional later: a public STUN for devices on different subnets.)

## Pairing without a signalling server
WebRTC needs the offer/answer SDP exchanged out of band. We do it manually:
1. Host creates `RTCPeerConnection`, waits for ICE gathering to finish, and compresses the offer SDP (strip unneeded lines, deflate, base64url).
2. Host shows it as a **QR code** and a copyable text code.
3. Guest scans/pastes it, creates the answer, and shows its own QR/code.
4. Host scans/pastes the answer; the channel opens.

Notes and risks:
- QR capacity is limited (about 2.9 KB); a compressed LAN-only SDP should fit. Fall back to a multi-part QR sequence or copy/paste if not.
- Camera access via `getUserMedia` requires **HTTPS** (GitHub Pages is fine) or localhost.
- Browsers may hide local IPs behind mDNS (`.local`) host candidates. This works on most home LANs but can fail on some networks (client isolation, guest Wi-Fi). Hotspot from one phone is the recommended fallback.
- Scanning uses `BarcodeDetector` where available, with a small JS fallback decoder.

## Message protocol (JSON, versioned)
| Message | Direction | Content |
|---|---|---|
| `hello` | both | protocol version, nickname |
| `start` | host -> guest | match seed, settings |
| `commit` | both | hash of placement + stances + upgrades |
| `reveal` | both | placement, stances, upgrades, nonce |
| `ready` / `unready` | both | setup state |
| `hash` | both | simulation state hash every 100 ticks |
| `ping` / `pong` | both | latency and liveness |
| `rematch` / `leave` | both | lifecycle |

## Deterministic simulation (key decision)
- The terrain height map is generated from the match seed (sent in `start`) with the same deterministic generator on both devices, so only the seed travels.
- Combat is a pure function: `simulate(boardState, upgrades, roundSeed) -> events`.
- Both devices run it independently from the same inputs, so **only inputs are sent**, not frames. Bandwidth is tiny and there is no mid-battle lag.
- Determinism rules: fixed timestep, stable iteration order (sorted by unit id), seeded PRNG (mulberry32), and **Whole numbers only in the simulation.** Every value in sim state is an integer: positions as tile coordinates plus integer sub-tile progress (1/1000 tile), HP and damage as integers, percentages and multipliers as integer basis points (10000 = 100%), times in ticks. Distances use grid metrics or an integer square root, never `Math.sqrt`. Division rounds down explicitly (`Math.floor` or `| 0` on safe ranges). No `Math.random`, no trig or other transcendental functions, no floats in anything that is hashed. Floats are fine in `src/render/` and `src/ui/`.
- **Desync detection:** both sides exchange state hashes; on mismatch, show an error and (host-authoritative fallback) the guest adopts the host's result.

## Fairness and cheating
- Commit-reveal prevents seeing the opponent's placement before committing. Because the game is cooperative-trust LAN play, we do not defend against a determined modified client.
- The host is the tiebreaker for disputes.

## Reconnect
- If the channel drops, both pause; a fresh pairing exchange can restore the match using a saved match snapshot (round number, units, XP, supply) held in `sessionStorage` on both devices. 60 s window, then forfeit.
