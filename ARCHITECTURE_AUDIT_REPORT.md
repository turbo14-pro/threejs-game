# Architecture Audit Report

**Project:** threejs-game (Food Frenzy Multiplayer 3D Game)
**Date:** 2026-12-16
**Auditor:** AI Architecture Review

---

## Executive Summary

This is a **3D multiplayer game** built with React + Three.js (React Three Fiber), Rapier physics, Zustand state management, and a custom WebSocket + msgpackr networking layer. The codebase demonstrates solid engineering in several areas (shared logic extraction, authoritative server architecture, deterministic bot AI) but suffers from **monolithic components**, **tight coupling**, and **insufficient module boundaries** that hinder AI navigability and future maintenance.

---

## 1. Monolithic Files Analysis

### 1.1 Critical Monoliths (>500 lines)

| File | Lines | Responsibility | Issues |
|------|-------|----------------|--------|
| `src/components/Player/PlayerController.jsx` | ~1,900 | Local player movement, camera, networking, collision, audio, jump state, dash, slide, knockback, teleport, respawn | **God component** - handles 12+ distinct concerns |
| `server/physics-worker.mjs` | ~1,000 | Physics simulation, player/bot/tinCan management, collision events, snapshots | Mixes simulation, entity management, networking |
| `server/ws-server.js` | ~1,100 | WebSocket server, bot AI loop, power-up management, match phase, client handling | 8+ responsibilities in one file |
| `src/store/useGameStore.js` | ~750 | Global state for: game, audio, player, multiplayer, bots, tinCans, effects, power-ups, settings, persistence | **Single massive store** - no domain separation |

### 1.2 Large Files (300-500 lines)

| File | Lines | Responsibility |
|------|-------|----------------|
| `src/shared/jumpStateMachine.js` | ~280 | Pure jump logic (shared client/server/bot) |
| `server/botBrain.js` | ~650 | Bot decision-making, personality, state machine |
| `server/botSteering.js` | ~280 | Pure steering math (shared worker/main) |
| `src/components/Player/RemotePlayer.jsx` | ~350 | Remote player rendering, interpolation, extrapolation |
| `src/config/playerConfig.js` | ~250 | All baseline values, power-up effects, helpers |

---

## 2. Architecture Friction Points

### 2.1 Shallow Modules (Interface ≈ Implementation)

**PlayerController.jsx** - The deletion test confirms shallowness: deleting it would *concentrate* complexity, not move it. Its interface (props: `sendUpdate`, `rigidBodyRef`) is nearly as complex as its implementation because it:
- Directly imports 15+ modules
- Manages 30+ `useRef`/`useState` variables
- Contains 8+ distinct subsystems (movement, camera, networking, audio, jump, dash, slide, collision)

**useGameStore.js** - Single store with 20+ state slices. No domain boundaries. Any component can mutate any slice. Testing requires full store mock.

### 2.2 Leaky Seams

| Seam | Leakage |
|------|---------|
| **Client ↔ Server** | `PlayerController` imports `setLocalPlayerWorldPos` from `PowerUpCoin.jsx` (world → player coupling) |
| **Physics ↔ Render** | `PlayerController` directly manipulates `rigidBodyRef.current.setLinvel()` in 12+ places |
| **Bot AI ↔ Physics** | `botBrain.js` calls `stepJumpState` but physics worker *also* calls it - dual authority |
| **Store ↔ Components** | Components call `useGameStore.getState().setPlayerPosition()` directly (bypassing React reactivity) |

### 2.3 Missing Locality

**Jump logic** is the *only* well-deepened module (`jumpStateMachine.js` - pure, shared, tested). But:
- `PlayerController` still duplicates grounded detection (ShapeCast logic lines 950-1020)
- Physics worker reimplements grounded check (lines 580-610)
- Bot brain calls `stepJumpState` but with different `veryCloseToGround` approximation

**Movement computation** (`characterControl.js`) is shared but:
- Client uses `computeVelocity` with `rotationY.current`
- Server uses `computeVelocity` with `inputData.rot`
- Bot steering computes its own `rot` via `atan2(-normX, -normZ)` - **divergent conventions**

### 2.4 Untestable Through Current Interface

| Module | Why Hard to Test |
|--------|------------------|
| `PlayerController` | Requires Three.js, Rapier, React, Zustand, WebSocket mocks |
| `physics-worker.mjs` | Requires Rapier WASM, worker_threads, message passing |
| `ws-server.js` | Requires WebSocket server, worker, bot AI, power-up manager |
| `useGameStore` | Persist middleware, SoundManager side effects, Logger |

---

## 3. Deepening Opportunities

### 3.1 Strong Recommendations

#### A. Decompose PlayerController into Deep Modules

**Current:** 1,900-line component with 12 concerns

**Proposed Deep Modules:**
```
src/components/Player/
├── PlayerController.jsx           (~200 lines - orchestrator only)
├── movement/
│   ├── usePlayerMovement.js       # Input → velocity (keyboard, gamepad, mobile)
│   ├── usePlayerPhysics.js        # Velocity → Rapier setLinvel (30Hz gate)
│   ├── useJumpController.js       # Jump state machine integration
│   ├── useDashController.js       # Dash state, cooldown, visual
│   └── useSlideController.js      # Slide state, duration, cooldown, sound
├── camera/
│   ├── useThirdPersonCamera.js    # Camera logic (rubber-band, raycast)
│   └── useCameraInput.js          # Mouse/touch/gamepad camera control
├── networking/
│   ├── useInputBroadcaster.js     # 30Hz input + position broadcast
│   └── useReconciliation.js       # Server snapshot → history re-simulation
├── audio/
│   └── usePlayerAudio.js          # Footsteps, slide, dash, jump, impact sounds
└── collision/
    └── usePlayerCollision.js      # onCollisionEnter → knockback, impact FX
```

**Benefits:**
- Each module has **one interface** (hook returning {state, actions})
- **Locality**: Jump logic stays in `useJumpController`, not scattered
- **Testability**: Pure logic hooks testable without Three.js/React
- **Leverage**: `usePlayerMovement` reusable for bots/remote players

#### B. Split useGameStore into Domain Stores

**Current:** Single 750-line store with 20+ slices

**Proposed Domain Stores:**
```
src/store/
├── useGameStore.js           # Core game state (phase, timer, state)
├── usePlayerStore.js         # Player (health, skin, position, stats)
├── useAudioStore.js          # Volumes, current track, reverb
├── useMultiplayerStore.js    # Remote players, wsRef, serverState
├── useBotStore.js            # Bot roster, names, matchScore
├── useTinCanStore.js         # TinCan entities
├── useEffectsStore.js        # Shockwaves, ripples, dashBlur, knockback
├── usePowerUpStore.js        # Active power-up, coin list
├── useSettingsStore.js       # Performance, graphics, debug categories
└── index.js                  # Re-exports + combined selector helpers
```

**Benefits:**
- **Deletion test**: Removing `useBotStore` concentrates bot logic, doesn't scatter it
- **Interface = test surface**: Each store's actions are its test API
- **Selective subscription**: Components only re-render on relevant domain changes
- **Persistence per domain**: Only `usePlayerStore` + `useSettingsStore` need persist

#### C. Unify Movement Conventions (Critical Seam)

**Problem:** Three different rotation conventions:
1. Client: `computeVelocity(input, rotationY.current, speed)` → forward = `-sin(rot), -cos(rot)`
2. Server: `computeVelocity(input, inputData.rot, speed)` → same
3. Bot steering: `rot = atan2(-normX, -normZ)` → **inverted!** forward = `sin(rot), cos(rot)`

**Solution:** Create `src/shared/movementConventions.js`:
```js
// Single source of truth for rotation ↔ direction mapping
export const MOVEMENT_CONVENTION = {
  // World direction (dx, dz) → camera rotation for physics
  worldDirToCamRot: (dx, dz) => Math.atan2(-dx, -dz),
  // Camera rotation → world forward direction
  camRotToWorldForward: (rot) => ({ x: -Math.sin(rot), z: -Math.cos(rot) }),
  // Camera rotation → world right direction
  camRotToWorldRight: (rot) => ({ x: Math.cos(rot), z: -Math.sin(rot) }),
};
```

All three code paths (client, server, bot) import and use this.

#### D. Extract Physics Worker into Domain Modules

**Current:** 1,000-line worker mixing simulation, entities, networking

**Proposed:**
```
server/physics/
├── physicsWorker.js           # Main loop, message handling (~150 lines)
├── simulation/
│   ├── stepWorld.js           # world.step + eventQueue drain
│   ├── playerSimulation.js    # Player input → forces (uses characterControl)
│   ├── botSimulation.js       # Bot input → forces (uses characterControl)
│   └── tinCanSimulation.js    # TinCan gravity, respawn
├── entities/
│   ├── playerEntity.js        # Player body + jumpState + anim
│   ├── botEntity.js           # Bot body + jumpState + anim + sliding
│   └── tinCanEntity.js        # TinCan body + spawnPos
├── collision/
│   └── handleCollisions.js    # Slide impact → knockback + events
└── snapshot/
    └── buildSnapshot.js       # Delta compression, quantization
```

---

### 3.2 Worth Exploring

#### E. Bot AI as a Deep Module

**Current:** `botBrain.js` (650 lines) + `botSteering.js` (280 lines) + duplicated in physics worker

**Observation:** Bot AI is already well-structured (pure functions, seeded RNG, personality). But:
- Physics worker reimplements `decideBotAction` logic for jump phase tracking
- `botBrain.js` calls `stepJumpState` but physics worker *also* calls it
- Bot steering is pure but only used by server, not physics worker

**Deepening:** Move bot AI into physics worker as authoritative simulation:
```
server/physics/botSimulation.js
  - Owns bot jumpState (authoritative)
  - Calls decideBotAction at 30Hz
  - Applies steering input directly to Rapier body
  - Emits anim state for snapshot
```
Server `ws-server.js` becomes pure networking + match orchestration.

#### F. RemotePlayer Interpolation as Reusable Hook

**Current:** `RemotePlayer.jsx` contains tick-based interpolation + extrapolation logic (200+ lines)

**Deepening:** Extract `useEntityInterpolation(entityId, buffer, serverTick)` hook:
- Reusable for bots, tinCans, projectiles
- Pure logic testable with fake snapshots
- `RemotePlayer.jsx` becomes thin render component

---

### 3.3 Speculative

#### G. Component-Level Physics Abstraction

**Current:** Components directly call `rigidBodyRef.current.setLinvel()`, `setTranslation()`, `applyImpulse()`

**Idea:** `usePhysicsBody(entityId)` hook providing:
```js
const { setVelocity, setPosition, applyImpulse, getVelocity } = usePhysicsBody('player');
```
- Encapsulates Rapier API
- Enables mock physics for testing
- Single place for NaN guards, coordinate transforms

#### H. Network Protocol as Explicit Schema

**Current:** Message shapes implicit in `ws-server.js` and `useNetworking.js`

**Idea:** `shared/protocol.js` with Zod/TypeBox schemas:
```js
export const ClientInputSchema = { type: 'input', tick: number, input: InputSchema, camRot: number, ... };
export const ServerSnapshotSchema = { type: 'snapshot', players: PlayerSchema[], ... };
```
- Generates TypeScript types
- Validates at runtime (dev)
- Documentation = code

---

## 4. AI Navigability Assessment

### 4.1 Current Pain Points for AI Agents

| Pattern | Example | Why Hard for AI |
|---------|---------|-----------------|
| **God component** | `PlayerController.jsx` | Must read 1,900 lines to understand one subsystem |
| **Implicit conventions** | Rotation math in 3 places | No single file to check; must cross-reference |
| **Side effects in render** | `setPlayerPosition` mutates store in `useFrame` | Non-reactive, hard to trace data flow |
| **Dual authority** | Jump state in client + server + bot | Which one wins? Where is truth? |
| **Magic numbers** | `0.0333` (30Hz), `2.6` (ShapeCast distance) | Scattered, no central config |

### 4.2 Files Optimized for AI Navigation (Good Patterns)

| File | Why Good |
|------|----------|
| `src/shared/jumpStateMachine.js` | Pure, typed, single responsibility, JSDoc, shared |
| `src/shared/characterControl.js` | Pure functions, exported individually, no side effects |
| `server/botSteering.js` | Pure math, no imports, testable, shared |
| `server/config/botConfig.js` | Constants only, single source of truth |
| `src/config/playerConfig.js` | All baselines, effects, helpers in one place |

### 4.3 Recommended AI-Friendly Patterns

1. **One concept → one file** (not one component → one file)
2. **Pure logic extracted** from React components into `src/shared/` or `src/hooks/`
3. **Explicit interfaces** (TypeScript types or JSDoc) for module boundaries
4. **Centralized conventions** (rotation, units, tick rates) in `src/shared/conventions.js`
5. **Domain stores** instead of monolithic store

---

## 5. Top Recommendation

### **Decompose PlayerController (3.1.A) + Split useGameStore (3.1.B)**

**Why this pair:**
1. **Highest leverage**: PlayerController is the most-changed file (movement, camera, networking, audio all evolve)
2. **Enables other deepening**: Domain stores make bot/physics extraction cleaner
3. **Immediate testability**: Hooks from PlayerController decomposition are unit-testable
4. **Reduces cognitive load**: 1,900 lines → 10 focused modules (~150 lines each)

**First step:** Extract `usePlayerMovement` and `useJumpController` (they're already using shared `characterControl` and `jumpStateMachine` - just need to move the glue code).

---

## 6. Architecture Decision Records (ADRs) Needed

| Topic | Current State | Decision Needed |
|-------|---------------|-----------------|
| **Rotation convention** | 3 divergent implementations | Standardize on `worldDirToCamRot` |
| **Jump authority** | Client + Server + Bot all run state machine | Single authority (physics worker) |
| **Store architecture** | Monolithic Zustand | Domain stores vs. single store with selectors |
| **Physics abstraction** | Direct Rapier calls in components | Hook-based vs. system-based |
| **Bot AI location** | Server (ws-server) + Worker (physics) | Worker-authoritative |

---

## Appendix: File Size Inventory

```
> 1000 lines:  2 files (PlayerController.jsx, ws-server.js)
 500-1000:    3 files (physics-worker.mjs, useGameStore.js, botBrain.js)
 300-500:     5 files (RemotePlayer.jsx, botSteering.js, jumpStateMachine.js, characterControl.js, playerConfig.js)
 100-300:     15+ files
 < 100:       30+ files
```

**Total TypeScript/JS: ~45 files, ~8,500 lines**

---

*Generated by architecture audit using `improve-codebase-architecture` skill vocabulary (module, interface, depth, seam, adapter, leverage, locality, deletion test).*