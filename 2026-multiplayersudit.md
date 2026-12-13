# 2026 Multiplayer Implementation Audit

## Executive Summary

This audit evaluates the current multiplayer implementation against the high-frequency authoritative multiplayer architecture specification. The implementation represents a Phase B: WS Binary Migration of what was originally a Geckos.io WebRTC setup. While significant progress has been made in migrating to a WebSocket + msgpackr binary protocol, several critical gaps exist when compared to the target high-frequency architecture.

Overall Score: 65/100 — Partially functional, missing core high-frequency multiplayer features.

---

## 1. System Topology & Network Transport

### Specification Requirements

- **Topology:** Dedicated authoritative client-server
- **Protocol:** UDP preferred; if using TCP/WS, must have custom reliability layer
- **Serialization:** Bit-packed, delta-compressed payloads with quantized floating-point transforms
- **Reliability:** Unreliable sequenced datagrams for state; ACK for critical transitions

### Current Implementation Analysis

| Requirement | Status | Details |
|---|---|---|
| Dedicated server topology | ✅ | WS server runs authority physics in worker_thread |
| UDP vs TCP/WS | ❌ | Using WebSocket (WS) instead of UDP. No custom RUDP layer. |
| Bit-packed delta compression | ⚠️ | Using msgpackr binary encoding, but **no delta compression** against acknowledged baseline. Full state broadcast every tick. |
| Quantized floating-point transforms | ❌ | Positions/quaternions sent as full floating-point numbers. |
| Sequenced unreliable datagrams | ❌ | State updates sent reliably (every tick). No stale packet discard. |
| ACK bitfields for critical state | ❌ | Not implemented. |

### Key Findings

- The server **broadcasts full player state snapshots every tick** (60Hz) rather than sending deltas or quantized positions.
- No per-client relevancy filtering based on baseline state — every tick contains all players within interest radius.
- **No sequence ID-based stale packet discard** on the client.
- msgpackr is used for binary encoding, but payloads are not optimized (no bit-packing, no quantization).

### Recommendations

1. **Migrate to UDP** or implement a custom RUDP layer on top of WS.
2. Implement **delta compression**: transmit only changed fields since last acknowledged snapshot.
3. **Quantize positions** to reduce bandwidth (e.g., 0.01 unit precision = 7 bits instead of 32-bit float).
4. Add **sequence numbering** with stale packet discard on the client.

---

## 2. Server Architecture: The Authoritative Simulation

### Specification Requirements

- **Deterministic input processing** with sequence integrity validation
- **Spatial partitioning & interest management** (Network Culling)
- **State snapshot generation** with per-client relevancy filter

### Current Implementation Analysis

| Requirement | Status | Details |
|---|---|---|
| Deterministic input processing | ✅ | Sequence ID validation in both server (physics-worker.mjs) and client (PlayerController). |
| Spatial partitioning / interest management | ✅ | `INTEREST_RADIUS = 200` units in ws-server.js. Bots always visible. |
| PVS / Line-of-sight culling | ❌ | Distance-based only. No actual LoS or acoustic propagation culling. |
| Per-client relevancy filter | ⚠️ | Filtered by interest radius, but **no baseline state tracking** for delta compression. |
| State snapshot at tick conclusion | ✅ | Snapshot broadcast every physics tick (60Hz). |

### Key Findings

- Interest radius culling is implemented but **only distance-based** (XY plane), no height/dZ filtering beyond what's needed.
- The `hashState` function exists for change detection but only skips sending if hash matches — **no delta compression of actually changed data**.
- **No octree/BVH** spatial acceleration structure — O(N) filter per client every tick.

### Recommendations

1. Implement **spatial acceleration structure** (octree or BVH) for efficient relevancy queries.
2. Add **height/vertical relevancy** filtering in addition to horizontal distance.
3. Track per-client **last acknowledged baseline** and only transmit changed properties.

---

## 3. Simulation Cadence

### Specification Requirements

- **Server tick rate:** 60Hz to 128Hz
- **Client upstream rate:** Match server tick rate or decouple

### Current Implementation Analysis

| Requirement | Status | Details |
|---|---|---|
| Server tick rate 60Hz | ✅ | `SIMULATION_RATE = 1000 / 60` in physics-worker.mjs |
| Client input rate | ⚠️ | Client sends inputs per-frame in `useNetworking.js`, but server buffers and processes at 60Hz. No explicit client-side tick tracking beyond sequence IDs. |

### Key Findings

- Server runs at **60Hz** which is at the lower end of the specified 60-128Hz range but acceptable.
- Client input tracking uses `sequenceTracker` but doesn't explicitly sync to server tick rate.
- The `physicsAccumulator` in PlayerController gates velocity application at 30Hz (comment says "matches server" but SIMULATION_RATE is 60Hz — inconsistency).

### Recommendations

1. Document and confirm the intended tick rate (60Hz appears intentional).
2. Ensure client input sampling is synchronized to server tick boundaries or properly decoupled.

---

## 4. Temporal Reconciliation (Lag Compensation)

### Specification Requirements

- **Circular history buffer** (200-500ms window)
- **Server-side rewind (SSR)** for hit detection
- **Lag compensation formula**: `T_eval = T_server - (RTT/2 + T_interp)`

### Current Implementation Analysis

| Requirement | Status | Details |
|---|---|---|
| Circular history buffer | ❌ | No history buffer on server. Inputs buffered per-player but not as circular history. |
| Server-side rewind | ❌ | Not implemented. No rollback hit detection. |
| Lag compensation formula | ❌ | Not implemented. |

### Current Implementation (What exists)

- Server buffers inputs per player: `inputBuffer: new Map()` keyed by tick (physics-worker.mjs lines 238, 572-577)
- Client reconciliation in PlayerController subscribes to `lastServerState` and:
  - Snaps position/velocity to server state (lines 194-220)
  - Re-applies unacknowledged inputs (lines 227-258)
  - Cleans up acknowledged sentInputs (lines 288-295)

### Key Findings

- Input buffering exists but **not as a circular history window** — grows unbounded (capped at 120 entries per player).
- **No server-side rollback** for hit compensation.
- Client reconciliation is **post-hoc** (after receiving snapshot) rather than proactive SSR.
- Velocity drift correction exists (lines 266-281).

### Recommendations

1. Implement **circular history buffer** of last 200-500ms of world state on server.
2. Add **server-side rewind** for weapon raycasts and ability targeting.
3. Implement proper **lag compensation** formula using RTT measurement.

---

## 5. Client Architecture: Latency Masking & Rendering

### Specification Requirements

- **Client-side prediction (CSP)**
- **Server reconciliation** with epsilon threshold snapping
- **Entity interpolation** behind real-time by fixed buffer (2× snapshot interval)
- **Entity extrapolation** (dead reckoning)

### Current Implementation Analysis

| Requirement | Status | Details |
|---|---|---|
| Client-side prediction | ⚠️ | Local physics runs via `@react-three/rapier`, but input prediction may desync. |
| Server reconciliation | ✅ | PlayerController reconciles to server state on snapshot receive (desync detection + snap + re-apply inputs). |
| Entity interpolation | ❌ | Remote entities rendered at received position — **no interpolation buffer**. |
| Dead reckoning extrapolation | ❌ | Not implemented. If packets lost, entities freeze or teleport. |

### Key Findings

- The client **does not interpolate** between snapshots. Remote player positions are set directly from received snapshots.
- **No dead reckoning** — if a packet is lost, the player model may freeze or jump.
- Client-side prediction exists (movement inputs applied locally) but reconciliation can cause visible snapping.

### Recommendations

1. Implement **entity interpolation** between the last two received snapshots.
2. Add **dead reckoning** using last known velocity/acceleration when packets are missing.
3. Use a **2× snapshot buffer** (e.g., render at `t-2/60` instead of `t-1/60`) for smoother motion.

---

## 6. Security & Anti-Cheat Architecture

### Specification Requirements

- **Server authority over state** — clients transmit intent, never state
- **Interest management** prevents info disclosure (PVS, occlusion culling)
- **Kernel-level anti-cheat** (not applicable for web, noted)
- **Binary hardening** (not applicable for web)

### Current Implementation Analysis

| Requirement | Status | Details |
|---|---|---|
| Server authority (inputs not state) | ✅ | Clients send `input` vectors, server simulates physics. No client-sent positions except initial teleport. |
| Interest management | ✅ | `INTEREST_RADIUS = 200` in ws-server.js. Viewer culling in snapshot generation. |
| Memory tampering protection | ❌ | Web game — no kernel driver possible. |
| Input validation / rate limiting | ⚠️ | Sequence ID rejection exists, but **no explicit rate limiting** on input ingestion. |
| Anti-cheat heuristics | ❌ | No backend telemetry for anomaly detection. |

### Key Findings

- **Excellent** that clients only send input vectors, not positions. This is the most important security feature.
- Interest radius culling prevents wallhack-style information disclosure.
- **No server-side validation** of kinematic bounds beyond what physics engine enforces.
- No detection of speedhacks or other client-side manipulation since inputs are just vectors.

### Recommendations

1. Add **server-side kinematic bounds checking** (max speed, acceleration rates).
2. Implement **rate limiting** on input sequence acceptance.
3. Add **backend telemetry** for anomaly detection (non-human movement patterns).

---

## 7. Detailed Comparison Summary

### What's Working Well

1. **Authoritative server** with physics simulation in worker_thread ✅
2. **Sequence ID validation** to reject duplicates/out-of-order ✅
3. **Interest radius culling** to reduce bandwidth ✅
4. **WebSocket binary protocol** with msgpackr ✅
5. **Reconciliation logic** on client with desync detection ✅
6. **Bot AI** running on server at proper tick rate ✅
7. **Power-up authority** server-verified ✅

### Critical Gaps

1. **No UDP/RUDP** — using WS instead (bandwidth + latency overhead)
2. **No delta compression** — full state broadcast every tick
3. **No quantization** of floating-point transforms
4. **No entity interpolation** on client — entities don't smoothly interpolate
5. **No dead reckoning** for packet loss recovery
6. **No circular history buffer** for lag compensation / SSR
7. **No server-side replay/rewind** for hit compensation

### Minor Gaps / Inconsistencies

1. **Tick rate mismatch**: physics-worker.mjs says 60Hz (`1000/60`) but comment references 30Hz
2. **No baseline state tracking** for delta compression on client
3. **Client reconciliation** re-applies inputs but doesn't use circular history

### Priority Fix Recommendations

#### P0 (Must Fix - Breaks Core Multiplayer)

1. **Implement delta compression / quantized positions** — reduce bandwidth from full state broadcast to only changed fields
2. **Add entity interpolation** on client — smooth remote player movement
3. **Implement dead reckoning** — recover from lost packets without teleportation

#### P1 (Should Fix - Performance & Bandwidth)

1. **Implement RUDP layer** or switch to UDP — proper reliability model
2. **Add circular history buffer** on server — enable lag compensation / SSR
3. **Add server-side kinematic bounds** — prevent speedhacks

#### P2 (Nice to Have - Polish)

1. **Add entity extrapolation** — better packet loss handling
2. **Implement full SSR** for weapon hit compensation
3. **Add backend anti-cheat telemetry** — statistical anomaly detection

#### P3 (Future - Architecture)

1. **Consider UDP migration** — for true high-frequency multiplayer
2. **Add client-side prediction** improvements — reduce perceived latency
3. **Implement interest management with PVS** — line-of-sight culling

---

## 8. Appendix: Current Code Flow Summary

### Server-Side Flow (ws-server.js → physics-worker.mjs)

1. WS connection accepts client
2. Client sends `"input"` → forwarded to physics worker
3. Physics worker buffers input per player by tick
4. Every 60ms (60Hz): `simulate()` runs:
   - Process buffered inputs.apply forces/impulses
   - Step Rapier physics engine
   - Handle collision events (impact resolution)
   - Build snapshot of all players + obstacles + tinCans
   - **Broadcast snapshot to ALL connected clients** (with interest radius culling)
5. Repeat

### Client-Side Flow (useNetworking.js → PlayerController)

1. WebSocket connection established
2. Client sends `"input"` messages with `sequenceId`
3. Server validates sequence, processes, snapshots
4. Snapshot received → `updateRemotePlayers()` → Redux store
5. PlayerController reconciliation effect subscribes to `lastServerState`:
   - If desync > 0.3m: snap to server state + re-apply unacknowledged inputs
   - Clean up acknowledged inputs
6. Render loop reads from physics state + reconciled history

### Missing Pieces

- No client-side interpolation between snapshots
- No server-side history for SSR / lag compensation
- No RUDP reliability layer
- No quantization or delta compression
- No dead reckoning for packet loss recovery