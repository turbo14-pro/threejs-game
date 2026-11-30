# Decision: Multiplayer Gamebase — Networking, Tick Rate & Anti-Cheat

## What & Why
Complete a server-authoritative gamebase for up to 8 players by closing the gaps between the already-shipped authoritative server and the target high-frequency architecture — while staying within the limits of the current stack (React Three Fiber + Rapier WASM) and host (Oracle free tier). The feasible outcome is a smooth, fair, **60 Hz** authoritative game with client prediction, lag compensation, delta+quantized snapshots, server-side anti-cheat, and a capped dynamic-obstacle set.

## Who
Players of the 3D multiplayer game (target 8 concurrent), and the dev/ops owner of the Oracle VM deployment.

## Constraints
- Host: Oracle free tier — **2 vCPU AMD EPYC 7551, ~950 MB RAM, no swap, Node v22**.
- Physics: Rapier3d-compat is **single-threaded WASM** in a worker → tick rate bounded by one vCPU.
- Clients are **browsers** → no raw UDP, no kernel-level anything.
- Language is plain JS/JSX; no TypeScript toolchain.
- Up to 8 human players + bots (currently 3).

## Non-Goals
- **Geckos.io / WebRTC** — rejected (see Decision Log #2).
- **128 Hz tick** — not achievable on this host.
- **Kernel / HWID / ML anti-cheat** — impossible for browser clients.
- **WebTransport migration in this phase** — documented as future work only.
- TypeScript migration; client rewrite beyond the targeted gap work.

## Assumptions
- The existing WebSocket + msgpackr transport (`useNetworking.js`, `server/ws-server.js`) remains the transport for this phase.
- The existing client prediction + reconciliation (`PlayerController.jsx`, `prediction.test.js`, `reconciliation.test.js`) remain the client model.
- 60 Hz is achievable only if profiling confirms the 2 vCPU budget; otherwise fall back to 30 Hz with an ADR.

## Decision Log

| # | Decision | Alternatives | Rationale |
|---|----------|-------------|-----------|
| 1 | Keep **WebSocket + msgpackr** as transport for this phase | Geckos.io (WebRTC), WebTransport | Already implemented and firewall-friendly; no NAT/TURN ops burden; right-sized for 8 players |
| 2 | **Reject Geckos.io** (remove dead deps) | Reintroduce Geckos/WebRTC | Team already migrated off it (decisions_log 2026-04-23: STUN, GECKOS_PUBLIC_IP, portRange hacks); high ops cost, no higher ceiling at 8 players |
| 3 | Raise authoritative tick **30 Hz → profiled 60 Hz** (re-derive tick-based timers) | Stay 30 Hz; attempt 128 Hz | Biggest felt responsiveness gain; 128 Hz impossible on 2 vCPU single-thread WASM |
| 4 | Add **server-side anti-cheat** (speed/rate clamps, violation counter → disconnect) | Client-only checks | Clients send intent, never state; architecture §4 "Server Authority" row |
| 5 | Replace hash-skip with **field-level delta + float quantization** | Keep whole-snapshot hash-skip | Meets architecture §1 (delta + quantization); measured ≥40% byte reduction target |
| 6 | Add **lag-compensation history buffer** (250 ms server rewind) | None | Architecture §2; prep for future hit-scan combat |
| 7 | Specify **interpolation (2× snapshot) + dead-reckoning extrapolation** windows | Leave implicit | Architecture §3; mostly present, now made explicit and tested |
| 8 | Cap **dynamic obstacles at ≤8** bodies | Make all 20 dynamic | Protects 60 Hz CPU budget and physics determinism |
| 9 | Consolidate shared physics into **`src/utils/baseGame.js`**; delete empty `src/shared/CharacterControl.js` + broken `src/shared/baseGame.js` | Keep parallel `src/shared/` module | Removes the earlier "extract to CharacterControl" confusion; single source of truth |

## Future Plan: WebTransport (HTTP/3 QUIC)

**Trigger conditions (adopt only if met):**
- Player count grows **beyond 8**, OR
- The game must guarantee **sub-50 ms under heavy packet loss** (competitive/ranked), OR
- WebSocket HoL blocking measurably degrades feel under loss.

**Why WebTransport over Geckos/WebRTC:**
- WebTransport (HTTP/3 / QUIC) is the W3C-standard successor giving **unreliable datagrams + reliable streams** without raw-UDP NAT pain.
- Avoids the signaling/TURN/port-range complexity the team already fled with Geckos.
- Browser support is maturing; server support via Node's HTTP/3 / QUIC tooling.

**Migration approach (when triggered):**
1. Introduce a transport abstraction behind the existing `useNetworking` interface (send input / receive snapshot) so WS and WebTransport are swappable.
2. Keep the **same authoritative worker, delta+quantized codec, anti-cheat, lag-comp, and interp/extrap** — only the pipe changes.
3. Re-run the load/perf suite (Phase 3.3) under WebTransport; compare latency-under-loss vs. WS.
4. Roll out behind a capability flag; keep WS as fallback.

**Not in this phase.** Recorded here and in `docs/adr/` so the decision is not relitigated.

## Approaches Considered
### Recommended: WebSocket gap-closure + 60 Hz (this plan)
Highest achievable outcome on this stack/host with the least risk; delivers the felt quality of "fast-paced" play for 8 players without re-opening solved ops pain.

### Alternative: Geckos.io / WebRTC now
Rejected — lateral-to-downward move: more ops, NAT/TURN risk, no higher ceiling at 8 players; the team already migrated away from it.

### Alternative: Full architecture (128 Hz, kernel anti-cheat, UDP/RUDP, global scale)
Not achievable on this stack/host — blocked by single-threaded WASM physics on 2 vCPU and the browser's inability to do raw UDP or kernel-level anything. Recorded as the ceiling that defines the feasible subset.