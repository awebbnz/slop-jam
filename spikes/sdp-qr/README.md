# QR/SDP size spike (S9)

Question: does a LAN-only WebRTC offer or answer fit in one QR code, with no signalling server?

Run: `node spikes/sdp-qr/run.mjs [delaySeconds]` (needs the global Playwright Chromium).

## Result (Chromium, 2026-12-07)
| Encoding | Offer size | QR version (byte mode) |
|---|---|---|
| Raw SDP | 560-590 chars | 15-16 |
| Deflate + base64url | 535-570 chars | 15 (an SDP this short barely compresses) |
| **Compact code** | **95-111 chars** | **5-7** |
| Compact code in a join link | 133-149 chars | 6-8 |

- The compact code carries only what differs between sessions: ICE ufrag and pwd, the DTLS
  SHA-256 fingerprint (32 bytes) and the UDP host candidates (IPv4 6 bytes, mDNS name or IPv6
  18 bytes each). The receiver rebuilds a fixed data-channel SDP around them (`codec.mjs`).
- Two pages connect through the codes alone, with mDNS names (the default) and with raw IPs
  (what Chrome gives once a camera permission is granted).
- The answer can arrive late: delivered 75 s after the guest created it, the channel still
  opened in a few milliseconds (the guest stays in ICE `checking` meanwhile).
- Each extra candidate costs about 26 chars; with a cap of 4 the code stays under QR version 10.
- ICE gathering without STUN servers ends about 300 ms after the first candidate; do not wait
  for `iceGatheringState === 'complete'` alone (it took 3 s here).

Not covered (needs real devices): Firefox and Safari accepting the rebuilt SDP, a camera scan,
networks with client isolation.

The production codec is `src/net/sdp-codec.ts`.
