# PlayerController Deepening Audit

**File:** `src/components/Player/PlayerController.jsx` (~1,950 lines)
**Date:** 2026-12-17
**Method:** `improve-codebase-architecture` skill vocabulary (module, interface, depth, seam, adapter, leverage, locality, deletion test)

---

## 1. Module Anatomy

### Current Interface (Props)
```jsx
PlayerController({ sendUpdate, rigidBodyRef: sharedBodyRef })
```
- `sendUpdate` — function to broadcast to server (input, position, impact, skin)
- `rigidBodyRef` — shared ref from GameCanvas (for LightFollower access)

### Internal State (30+ refs/state)
| Category | Count | Examples |
|----------|-------|----------|
| Movement refs | 8 | `moveX`, `moveZ`, `walkingInput`, `jumpingInput`, `slidingInput`, `dashInput` |
| Jump state | 6 | `jumpState` (ref), `jumpPhase`, `jumpCount`, `jumpTransitionId`, `animConfig`, `targetRotationY` |
| Dash state | 6 | `isDashing`, `isDashingVisual`, `dashCooldown`, `prevDashInput`, `dashDir`, `dashStartPos` |
| Slide state | 6 | `isSliding`, `slideTimer`, `slideSoundRef`, `slideFadeRef`, `slideCooldown`, `intendedSlideDuration` |
| Networking | 4 | `netTick`, `physicsAccumulator`, `netAccumulator`, `inputHistory`, `sentInputs` |
| Camera | 8 | `rotationY`, `rotationX`, `zoomDistance`, `smoothRotY`, `smoothRotX`, `smoothZoom`, `intendedZoom`, `lastPinchTime` |
| Audio | 4 | `slideSoundRef`, `dashSoundRef`, `slideFadeRef`, `dashFadeRef` |
| Collision/knockback | 5 | `externalForce`, `worldVelocityRef`, `preImpactVelocity`, `isSlidingRef`, `impactTracker` |
| Teleport/respawn | 3 | `pendingTeleport`, `pendingRespawn`, `teleportRetries` |
| Misc | 6 | `hSpeedRef`, `currentlyGroundedRef`, `currentPhaseRef`, `actualWalkingRef`, `lastDamageTime`, `dashSoundRef` |

### External Dependencies (23 imports)
- **React/Three.js**: 6 (react, @react-three/fiber, @react-three/drei, @react-three/rapier, three, zustand)
- **Shared logic**: 3 (characterControl, jumpStateMachine, playerConfig)
- **Components**: 3 (PlayerModel, PowerUpCoin, botRegistry, BotAI)
- **Store**: 1 (useGameStore - 15+ selectors)
- **Utils**: 4 (SoundManager, audioDebugFlags, debugLog, useGamepad)
- **Constants**: 1 (SIM_RUNNING_STATES)

---

## 2. Deletion Test Results

| Subsystem | Delete? | Result |
|-----------|---------|--------|
| **Movement input → velocity** | Yes | **Concentrates** - logic lives in `characterControl.computeVelocity` already |
| **Jump state machine** | Yes | **Concentrates** - already extracted to `jumpStateMachine.js` (pure, shared) |
| **Dash logic** | Yes | **Concentrates** - cooldown, visual, sound, blur all local |
| **Slide logic** | Yes | **Concentrates** - duration scaling, cooldown, sound fade all local |
| **Camera (rubber-band + raycast)** | Yes | **Concentrates** - 200 lines of pure camera math |
| **Networking (broadcast + reconciliation)** | Yes | **Concentrates** - 150 lines of tick management, history, re-simulation |
| **Audio (footsteps, slide, dash, jump, impact)** | Yes | **Concentrates** - all sound triggers local |
| **Collision handling** | Yes | **Concentrates** - Newtonian impact resolution, bot/human/TinCan branches |
| **Teleport/respawn** | Yes | **Concentrates** - 100 lines of spawn logic duplicated from store |
| **Ground detection (ShapeCast)** | Yes | **Concentrates** - duplicated in physics-worker.mjs and botBrain.js |

**Verdict:** PlayerController is **shallow** — its interface (2 props) is trivial compared to its 1,950-line implementation. Deleting it would *concentrate* complexity into 10 focused modules, not scatter it.

---

## 3. Friction Points (Architecture Vocabulary)

### 3.1 Missing Locality
| Concept | Scattered Across | Should Be In One Module |
|---------|------------------|-------------------------|
| **Ground detection** | PlayerController (lines 950-1020), physics-worker.mjs (580-610), botBrain.js (approx) | `useGroundDetection` hook |
| **Jump phase** | jumpStateMachine (pure), PlayerController (refs + UI sync), physics-worker (authoritative), botBrain (tracks) | Single authority: physics-worker |
| **Movement conventions** | characterControl (computeVelocity), botSteering (atan2(-normX,-normZ)), PlayerController (rotationY) | `movementConventions.js` adapter |
| **Slide duration scaling** | PlayerController (lines 1030-1050), physics-worker (slideVx/slideVz) | `useSlideController` hook |

### 3.2 Leaky Seams
| Seam | Leakage |
|------|---------|
| **Client ↔ Server** | `setLocalPlayerWorldPos` imported from `PowerUpCoin.jsx` (world → player coupling) |
| **Physics ↔ Render** | Direct `rigidBodyRef.current.setLinvel()` in 12+ places |
| **Store ↔ Component** | `useGameStore.getState().setPlayerPosition()` mutates store in `useFrame` (bypasses React reactivity) |
| **Bot ↔ Player** | `damageBot`, `applyBotKnockback`, `getBotVelocity` imported from `botRegistry` + `BotAI` |

### 3.3 Untestable Through Current Interface
- Requires: Three.js canvas, Rapier world, React context, Zustand store, WebSocket mock, SoundManager, gamepad
- No pure logic extraction — everything runs inside `useFrame` callback
- Side effects (sound, store mutations, network sends) interleaved with computation

---

## 4. Deepening Candidates

### Candidate 1: `usePlayerMovement` Hook (Strong)
**Files involved:** PlayerController lines 850-950 (input aggregation + computeVelocity)
**Problem:** Input handling (keyboard, mobile, gamepad) + velocity computation mixed with dash/slide gating
**Solution:** Extract pure hook:
```js
// Returns { moveX, moveZ, walkingInput, jumpingInput, slidingInput, dashInput }
function usePlayerInput({ isDashing, menuOpen, keys, mobileInput, gamepad }) { ... }
```
**Locality:** All input sanitization (`finiteNum`) in one place
**Leverage:** Reusable for bot input simulation, replay system
**Test surface:** Pure function (input object → velocity object) — no React, no Three.js

### Candidate 2: `useJumpController` Hook (Strong)
**Files involved:** PlayerController lines 1150-1220 (jumpInput prep + stepJumpState + UI sync)
**Problem:** Jump state machine is shared (good) but glue code (input prep, sound trigger, React state sync) lives in PlayerController
**Solution:** Hook owning `jumpState` ref + returning `{ jumpPhase, jumpCount, applyPhysicsJump, soundTrigger }`
```js
function useJumpController({ currentlyGrounded, veryCloseToGround, jumpingInput, walkingInput, moveDir, currentVelocity, animConfig, powerUp }) { ... }
```
**Locality:** All jump-related refs (`jumpState`, `jumpPhase`, `jumpCount`, `jumpTransitionId`) encapsulated
**Interface = test surface:** Input object → actions object (applyPhysicsJump, soundTrigger, etc.)

### Candidate 3: `useDashController` Hook (Strong)
**Files involved:** PlayerController lines 950-1030 (dash activation, timer, visual, sound, blur)
**Problem:** Dash logic spans activation, cooldown, visual state, sound fade, radial blur trigger
**Solution:** Hook returning `{ isDashing, isDashingVisual, activateDash, updateDash }`
**Locality:** All dash refs (`isDashing`, `dashCooldown`, `dashDir`, `dashStartPos`, `dashSoundRef`, `dashFadeRef`) encapsulated

### Candidate 4: `useSlideController` Hook (Strong)
**Files involved:** PlayerController lines 1030-1150 (slide activation, duration scaling, cooldown, sound fade)
**Problem:** Slide duration tied to velocity, cooldown scales with duration, sound fade state machine
**Solution:** Hook returning `{ isSliding, activateSlide, updateSlide }`
**Locality:** All slide refs (`slideTimer`, `slideSoundRef`, `slideFadeRef`, `slideCooldown`, `intendedSlideDuration`) encapsulated

### Candidate 5: `useThirdPersonCamera` Hook (Strong)
**Files involved:** PlayerController lines 1450-1650 (camera smoothing, raycast, rubber-band, zoom)
**Problem:** 200 lines of camera math mixed with player logic; uses `camera.userData` for state
**Solution:** Hook returning `{ cameraPosition, cameraRotation, updateCamera }`
```js
function useThirdPersonCamera({ playerPos, rotationY, rotationX, zoomDistance, camera, world, rapier, rigidBodyRef, delta }) { ... }
```
**Locality:** All camera refs (`smoothRotY`, `smoothRotX`, `smoothZoom`, `intendedZoom`, `lastPinchTime`, `camera.userData`) encapsulated
**Adapter:** Wraps Rapier `castShape`/`castRay` behind interface

### Candidate 6: `useInputBroadcaster` Hook (Strong)
**Files involved:** PlayerController lines 1350-1430 (netTick, physicsAccumulator, sendUpdate, history, sentInputs)
**Problem:** Networking protocol (30Hz tick, sequenceId, reconciliation history) mixed with movement
**Solution:** Hook returning `{ broadcastInput, broadcastPosition, reconcile }`
**Locality:** All networking refs (`netTick`, `physicsAccumulator`, `netAccumulator`, `inputHistory`, `sentInputs`) encapsulated
**Seam:** `sendUpdate` passed as dependency (adapter pattern)

### Candidate 7: `usePlayerAudio` Hook (Worth Exploring)
**Files involved:** PlayerController lines 1050-1150 (footstep callback, slide sound, dash sound, jump sound, impact sounds)
**Problem:** Sound triggers scattered across jump/dash/slide/collision; `playFootstep` callback closes over refs
**Solution:** Hook returning `{ playFootstep, playSlide, playDash, playJump, playImpact }`
**Locality:** All audio refs (`slideSoundRef`, `dashSoundRef`, `slideFadeRef`, `dashFadeRef`) encapsulated

### Candidate 8: `usePlayerCollision` Hook (Worth Exploring)
**Files involved:** PlayerController lines 1750-1950 (handleCollision + Newtonian impact + bot/human/TinCan branches)
**Problem:** Collision handler does too much: snapshot WASM refs, resolve impact, apply impulse, trigger sounds/FX, network send
**Solution:** Hook returning `{ onCollisionEnter }` with pure `resolveImpact` from characterControl
**Adapter:** Wraps Rapier collision event → plain object

### Candidate 9: `useTeleportRespawn` Hook (Speculative)
**Files involved:** PlayerController lines 500-650 (teleport subscription, respawn subscription, spawn logic)
**Problem:** Spawn position logic duplicated in `useGameStore.spawnPlayerAtRandomLocation`
**Solution:** Hook + single spawn utility in `shared/spawnUtils.js`

---

## 5. Before/After Architecture

### Before (Shallow Module)
```
PlayerController.jsx (1,950 lines)
├── Props: sendUpdate, rigidBodyRef
├── 30+ useRef/useState
├── 15+ useEffect subscriptions
├── 1 massive useFrame (movement + camera + networking + audio + collision)
└── Returns JSX (RigidBody + PlayerModel + ContactShadow)
```

### After (Deep Modules + Thin Orchestrator)
```
PlayerController.jsx (~150 lines)
├── usePlayerMovement()      → { moveX, moveZ, walkingInput, jumpingInput, slidingInput, dashInput }
├── useJumpController()      → { jumpPhase, jumpCount, applyPhysicsJump, soundTrigger }
├── useDashController()      → { isDashing, isDashingVisual, activateDash }
├── useSlideController()     → { isSliding, activateSlide }
├── useThirdPersonCamera()   → { updateCamera }
├── useInputBroadcaster()    → { broadcastInput, broadcastPosition, reconcile }
├── usePlayerAudio()         → { playFootstep, playSlide, playDash, playJump, playImpact }
├── usePlayerCollision()     → { onCollisionEnter }
├── useTeleportRespawn()     → { pendingTeleport, pendingRespawn }
└── JSX composition (unchanged)
```

Each hook:
- **Single responsibility** (one concept)
- **Pure interface** (input object → output object)
- **Encapsulated refs** (no leakage)
- **Testable in isolation** (no React/Three.js required for pure logic)

---

## 6. Critical Seam: Movement Conventions

**Current friction:** Three divergent rotation→direction mappings:
1. **Client (characterControl):** `vx = -sin(rot), vz = -cos(rot)` (forward = negative Z)
2. **Server (physics-worker):** Same as client
3. **Bot steering:** `rot = atan2(-normX, -normZ)` → forward = `sin(rot), cos(rot)` (**INVERTED**)

**Deepening:** Create `src/shared/movementConventions.js` (adapter):
```js
export const MOVEMENT_CONVENTION = {
  // World direction (dx, dz) → camera rotation for physics
  worldDirToCamRot: (dx, dz) => Math.atan2(-dx, -dz),
  // Camera rotation → world forward direction
  camRotToWorldForward: (rot) => ({ x: -Math.sin(rot), z: -Math.cos(rot) }),
  // Camera rotation → world right direction
  camRotToWorldRight: (rot) => ({ x: Math.cos(rot), z: -Math.sin(rot) }),
};
```
All three code paths import this. **One adapter = hypothetical seam; two = real.** Currently zero adapters.

---

## 7. Top Recommendation

**Start with: `usePlayerMovement` + `useJumpController` + `useDashController` + `useSlideController`**

**Why:**
1. **Highest leverage** — these 4 hooks cover 60% of PlayerController lines
2. **Already use shared logic** — `characterControl` and `jumpStateMachine` are pure; just need to move glue code
3. **Immediate testability** — each hook's interface is its test surface
4. **Enables bot reuse** — bots can use `usePlayerMovement`/`useJumpController` for consistent simulation
5. **Low risk** — no JSX changes, no store architecture changes

**Sequence:**
1. Extract `usePlayerMovement` (input → velocity)
2. Extract `useJumpController` (jump state machine glue)
3. Extract `useDashController` (dash state machine)
4. Extract `useSlideController` (slide state machine)
5. Then tackle camera, networking, audio, collision

---

## 8. ADR Conflicts

| Potential ADR | Current State | Conflict? |
|---------------|---------------|-----------|
| "Jump authority = physics worker" | Client + Server + Bot all run `stepJumpState` | **Yes** — but deepening hooks doesn't decide authority; it just encapsulates the client-side prediction logic |
| "Single store vs domain stores" | Monolithic `useGameStore` | **No** — hooks can select only what they need; store split is orthogonal |
| "Physics abstraction layer" | Direct Rapier calls everywhere | **No** — hooks can wrap Rapier calls; abstraction can come later |

---

*Generated using `improve-codebase-architecture` skill vocabulary. No implementation — exploration only.*

### Hypothetical Seams (Single Adapter = Hypothetical)

| Seam | Only Used By | Should Become Real? |
|------|--------------|---------------------|
| Jump state machine | PlayerController only | **Yes** — botBrain mirrors it, physics-worker tracks it |
| Dash mechanics | PlayerController only | **Yes** — physics-worker applies dash for bots |
| Slide mechanics | PlayerController only | **Yes** — physics-worker applies slide for bots |
| Camera system | PlayerController only | **Yes** — reusable for spectator/remote cameras |
| Reconciliation logic | PlayerController only | **Yes** — pattern reusable for bots/remote players |
| Input broadcast protocol | PlayerController only | **Yes** — bots send similar input format |

---

## Proposed Deepened Module Structure

```
src/components/Player/
├── PlayerController.jsx                    # Thin orchestrator (~80 lines)
│   ├── usePlayerController()               # Main hook composing all sub-hooks
│   └── <PlayerController />                # JSX only: RigidBody, CapsuleCollider, PlayerModel, ContactShadow
│
├── movement/
│   ├── useMovementInput.js                 # Input aggregation (keyboard/mobile/gamepad) → {moveX, moveZ, walking, jumping, sliding, dash}
│   ├── useJumpStateMachine.js              # Jump phase (launch/air/land/doublejump) → {jumpPhase, jumpCount, jumpTimer, physicsJumpTriggered, jumpLock}
│   ├── useDashSlide.js                     # Dash + slide mechanics → {isDashing, isSliding, dashCooldown, slideCooldown, dashDir, slideTimer}
│   └── useVelocityApplication.js           # Physics accumulator (30Hz gate), external force decay, setLinvel
│
├── camera/
│   ├── useThirdPersonCamera.js             # Camera logic: smooth, castShape collision, rubber-band zoom, look-at
│   ├── useCameraInput.js                   # Mouse/touch/gamepad camera input → {rotationY, rotationX, zoomDistance}
│   └── useCameraShake.js                   # (Future) screen shake from impacts
│
├── networking/
│   ├── useInputBroadcaster.js              # 30Hz input broadcast, sequenceId tracking, sentInputs Map
│   ├── useReconciliation.js                # Server snap + re-simulate unacknowledged inputs
│   ├── usePositionBroadcaster.js           # Legacy position broadcast (every 2 ticks)
│   └── useHistoryBuffer.js                 # inputHistory ring buffer (120 entries)
│
├── collision/
│   ├── useSlideImpact.js                   # Aggressor slide collision → knockback, damageBot, shockwave, sound
│   ├── useVictimKnockback.js               # Victim-side knockback from sliding player
│   ├── useTinCanCollision.js               # TinCan metal-hit sound
│   └── useCollisionHandler.js              # Main onCollisionEnter dispatching to above
│
├── audio/
│   └── usePlayerAudio.js                   # All sound playback: footsteps, slide, dash, jump, land, hit, metal-hit, teleport
│
├── animation/
│   └── useAnimationState.js                # Computes PlayerModel props: isMoving, moveDir, isSprinting, jumpPhase, isSliding, hSpeed
│
├── lifecycle/
│   ├── useTeleportRespawn.js               # Teleport (pendingTeleport, sanitize, retry), respawn, kill-plane
│   ├── usePowerUpEffects.js                # Power-up expiration, speed/jump/dash/slide multipliers
│   └── useSkinSync.js                      # Send skin to server on mount/change
│
└── constants/
    ├── playerPhysicsConstants.js           # Capsule geometry, collision groups, SIM_RUNNING_STATES
    ├── jumpConstants.js                    # JUMP_LAUNCH_TICKS, JUMP_LAND_TICKS, triggerTime formula
    └── cameraConstants.js                  # DEFAULT_ZOOM, sweepRadius, damp factors
```

---

## Detailed Hook Specifications

### 1. `useMovementInput` — Pure Input → Velocity Intent

```javascript
// Input: keys, mobileInput, gamepad, isDashing, menuOpen
// Output: { moveX, moveZ, walkingInput, jumpingInput, slidingInput, dashInput }
// Dependencies: characterControl.computeVelocity, getWalkSpeed, getSprintSpeed
// Testability: Pure function — feed keys, assert moveX/moveZ
```

**Extracts:** Lines 850-920 (input aggregation + computeVelocity call)

---

### 2. `useJumpStateMachine` — Most Complex Sub-System

```javascript
// Input: currentlyGrounded, veryCloseToGround, jumpingInput, currentVelocity, animConfig, walkingInput, powerUp
// Output: { jumpPhase, jumpCount, jumpTimer, physicsJumpTriggered, jumpLock, setJumpPhase }
// State: jumpPhase ("none"|"launch"|"air"|"land"|"doublejump"), jumpCount, jumpTimer, physicsJumpTriggered, jumpLock
// Dependencies: getMaxJumps, animConfig (launchFrames, landFrames), PLAYER_BASELINE.movement.doubleJumpDuration
// Testability: Feed grounded/velocity/input sequences, assert phase transitions
```

**Extracts:** Lines 1150-1350 (entire jump state machine — 200 lines)

**Key Insight:** This mirrors `botBrain.js` jump tracking and `physics-worker.mjs` jump phase tracking. **Should be shared.**

---

### 3. `useDashSlide` — Two Related Mechanics

```javascript
// Dash Input: dashInput, prevDashInput, isDashing, dashCooldown, powerUp
// Dash Output: { isDashing, isDashingVisual, dashCooldown, dashDir, dashStartPos, dashSoundRef, dashFadeRef }
// Slide Input: slidingInput, isSliding, currentlyGrounded, moving, walkingInput, slideCooldown, slideTimer
// Slide Output: { isSliding, slideTimer, slideCooldown, intendedSlideDuration, slideSoundRef, slideFadeRef }
// Dependencies: canUseDash, getDashConfig, shouldEndDash, getSlideSpeed, soundManager, stopLoopSound
// Testability: Feed input sequences, assert dash/slide activation + cooldown + sound fade
```

**Extracts:** Lines 920-1150 (dash + slide — 230 lines)

---

### 4. `useThirdPersonCamera` — Largest Self-Contained System

```javascript
// Input: playerPos, rotationY, rotationX, zoomDistance, camera, world, rapier, rigidBodyRef, delta, isTouchDevice
// Output: { camera.position, camera.lookAt, smoothRotY, smoothRotX, camera.userData.currentZoom }
// State: smoothRotY, smoothRotX, smoothZoom, camera.userData (smoothedTarget, _cameraShape, currentZoom, _sweepRadius)
// Dependencies: THREE.MathUtils.damp, rapier.Ball, world.castShape, world.castRay
// Testability: Mock world.castShape, assert zoom collision avoidance, rubber-band recovery
```

**Extracts:** Lines 1550-1750 (camera system — 200 lines)

**Reusability:** Spectator camera, remote player camera, cinematic camera

---

### 5. `useReconciliation` — Critical for Multiplayer Correctness

```javascript
// Input: lastServerState, rigidBodyRef, inputHistory, sentInputs, netTick, sendUpdate
// Output: None (side effects: setTranslation, setLinvel, history cleanup, sentInputs cleanup)
// Dependencies: computeVelocity, getWalkSpeed, getSprintSpeed, debugLog
// Testability: Mock serverState with pos/vel/tick, mock history entries, assert snap + re-simulate
```

**Extracts:** Lines 150-350 (reconciliation effect — 200 lines)

---

### 6. `useCollisionHandler` — Dispatches to Specialized Handlers

```javascript
// Input: e (collision event), rigidBodyRef, playerGroupRef, worldVelocityRef, isSlidingRef, powerUp, sendUpdate, soundManager, etc.
// Output: None (side effects: applyImpulse, damageBot, addShockwave, triggerRipple, sound)
// Sub-handlers:
//   - useSlideImpact (aggressor): bot vs human vs TinCan
//   - useVictimKnockback (victim): glancing blow + velocity blend
//   - useTinCanCollision: metal-hit sound
// Dependencies: resolveImpact, getBotVelocity, applyBotKnockback, damageBot, computeHitVolume, getPowerUpEffect
// Testability: Mock collision event with other.userData, assert correct sub-handler called
```

**Extracts:** Lines 1750-2000 (handleCollision — 250 lines)

---

### 7. `usePlayerAudio` — All Sound Playback

```javascript
// Footsteps: playFootstep callback (velocity-based rate)
// Slide: start + rapid fade (slideFadeRef)
// Dash: start + rapid fade (dashFadeRef)
// Jump: launch (one-shot)
// Land: land (one-shot)
// Double jump: jump (one-shot)
// Hit: computeHitVolume(closingSpeed)
// Metal-hit: TinCan slide impact
// Teleport: teleport (one-shot)
// Knockback: hit (one-shot)
// Dependencies: soundManager, audioFlag, stopLoopSound, playerGroupRef, hSpeedRef, currentlyGroundedRef, currentPhaseRef, actualWalkingRef
// Testability: Mock soundManager, assert correct sound + volume + rate for each trigger
```

**Extracts:** Scattered across jump, slide, dash, collision, teleport — **100 lines total**

---

## Dependency Graph (What Imports What)

```
PlayerController.jsx (orchestrator)
├── useMovementInput
│   └── characterControl.computeVelocity (shared)
├── useJumpStateMachine
│   ├── animConfig (store)
│   ├── PLAYER_BASELINE (config)
│   └── getMaxJumps (config)
├── useDashSlide
│   ├── canUseDash, getDashConfig, shouldEndDash (config)
│   ├── getSlideSpeed (shared)
│   └── soundManager, stopLoopSound (utils)
├── useVelocityApplication
│   └── physicsAccumulator (30Hz gate)
├── useThirdPersonCamera
│   ├── rapier, world (useRapier)
│   └── THREE.MathUtils.damp
├── useCameraInput
│   └── store.cameraInput
├── useInputBroadcaster
│   ├── sendUpdate (prop)
│   └── netTick, netAccumulator
├── useReconciliation
│   ├── lastServerState (store)
│   ├── inputHistory, sentInputs
│   └── computeVelocity (shared)
├── usePositionBroadcaster
│   └── sendUpdate (prop)
├── useHistoryBuffer
│   └── inputHistory (ring buffer)
├── useCollisionHandler
│   ├── useSlideImpact
│   │   ├── resolveImpact (shared)
│   │   ├── getBotVelocity, applyBotKnockback, damageBot (botRegistry)
│   │   ├── BOT_COMBAT (BotAI)
│   │   └── getPowerUpEffect (config)
│   ├── useVictimKnockback
│   │   └── resolveImpact (shared)
│   └── useTinCanCollision
├── usePlayerAudio
│   ├── soundManager (utils)
│   ├── audioFlag (utils)
│   └── stopLoopSound
├── useAnimationState
│   └── hSpeedRef, jumpPhase, moveDir, isWalking, isSliding, jumpLock
├── useTeleportRespawn
│   ├── store (teleportCount, respawnCount, pendingTeleportTarget)
│   ├── sanitizeTeleportTarget, TELEPORT_BOUNDS
│   └── soundManager
├── usePowerUpEffects
│   ├── store.powerUp
│   ├── getPowerUpEffect, PLAYER_BASELINE (config)
│   └── clearPowerUp (store)
└── useSkinSync
    ├── store.selectedSkin
    └── sendUpdate (prop)
```

---

## Shared Code That Should Move to `src/shared/`

| Code | Current Location | Should Move To |
|------|------------------|----------------|
| Jump phase constants (JUMP_LAUNCH_TICKS, JUMP_LAND_TICKS, triggerTime formula) | PlayerController, physics-worker.mjs, botBrain.js | `src/shared/jumpConstants.js` |
| Capsule geometry (halfHeight=1.5, radius=1, bottom offset -2.5) | PlayerController, RemotePlayer, physics-worker.mjs | `src/shared/characterConstants.js` |
| Collision groups (0x00010001, 0x0002ffff) | PlayerController, RemotePlayer, physics-worker.mjs | `src/shared/collisionGroups.js` |
| Power-up effect getters (getPowerUpEffect) | PlayerController, physics-worker.mjs, botBrain.js | `src/config/powerUpConfig.js` (already exists but incomplete) |
| Cereal box placement (seed 42) | PlayerController (teleport), Arena.jsx, ws-server.js, physics-worker.mjs | `src/shared/worldGeneration.js` |
| TinCan placement (seed 43) | ws-server.js, physics-worker.mjs | `src/shared/worldGeneration.js` |

---

## Before/After Comparison

### Before: Single 2000-line Component

```
PlayerController.jsx
├── 50+ useRef/useState declarations
├── 15+ useEffect hooks
├── 1 massive useFrame (1000+ lines)
├── 1 massive handleCollision (250 lines)
├── Scattered sound calls
└── JSX at bottom
```

**Problems:**
- Finding "jump logic" = search 2000 lines
- Changing dash = touch useFrame + collision + sound + JSX
- Testing = impossible (requires full React + Rapier + store)
- AI navigation = "where is X?" → grep → read 500 lines context

### After: Composed Hooks + Thin Orchestrator

```
PlayerController.jsx (80 lines)
├── usePlayerController() → composes 12 hooks
└── JSX only

movement/useJumpStateMachine.js (150 lines)
├── Pure state machine
├── Unit testable with mocked inputs
└── Shared with botBrain + physics-worker

camera/useThirdPersonCamera.js (180 lines)
├── Pure camera logic
├── Reusable for spectator/remote
└── Unit testable with mocked world.castShape

networking/useReconciliation.js (120 lines)
├── Pure reconciliation algorithm
├── Testable with mocked history/serverState
└── Pattern reusable for bots
```

**Benefits:**
- **Locality:** Jump logic in one file, camera in another
- **Leverage:** Change dash cooldown → edit `useDashSlide.js` only
- **Testability:** Each hook testable in isolation (Jest + mocked deps)
- **AI-navigability:** "Find jump logic" → open `useJumpStateMachine.js`

---

## Migration Strategy (Non-Goal: Just Exploration)

If implementing, the skill recommends **grilling loop** first:
1. Walk constraints: What must stay in React component vs pure hook?
2. Define seam interfaces: What does each hook return? What does it need?
3. Identify what sits behind the seam: Rapier world, store, soundManager
4. Determine what tests survive: Unit tests for pure logic, integration for React hooks
5. Update `GLOSSARY.md` with new terms: "JumpPhase", "ReconciliationSnapshot", "CameraRubberBand"

---

## Recommendation Strength: **STRONG**

**Why:**
1. **Highest friction** in codebase — touched most often during feature work
2. **Deletion test passes decisively** — 15 concerns concentrate here
3. **Clear natural seams** — each sub-system has distinct inputs/outputs
4. **Shared logic exists** — jump tracking, dash/slide, collision resolution already duplicated in botBrain/physics-worker
5. **Testability gap** — zero unit tests for any of the 15 concerns currently

**Risk:** Medium — requires careful extraction to preserve frame-perfect behavior (physics accumulator timing, reconciliation sequence, sound fade timing)

**Next Step:** Per skill process, present this audit and ask: **"Which sub-system would you like to explore first?"** (e.g., jump state machine, camera, reconciliation, collision handler)