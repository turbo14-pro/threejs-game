# Findings: Movement Hooks Migration

**Source:** PlayerController deepening audit (PLAYERCONTROLLER_DEEPENING_AUDIT.md)
**Date:** 2026-12-17

---

## Existing Code Analysis

### PlayerController.jsx (~1,950 lines)
**Location:** `src/components/Player/PlayerController.jsx`

**Current Structure:**
- Single massive component with 30+ useRef/useState
- 15+ useEffect subscriptions
- 1 massive useFrame callback handling all concerns
- Direct Rapier calls in 12+ places
- Direct Zustand store mutations in useFrame

### Shared Logic Already Extracted (Good Foundation)

| Module | Location | Exports | Used By |
|--------|----------|---------|---------|
| `characterControl.js` | `src/shared/characterControl.js` | `computeVelocity`, `getWalkSpeed`, `getSprintSpeed`, `getDashSpeed`, `getSlideSpeed`, `getSpeed`, `getJumpVelocity`, `getAirJumpVelocity`, `isGrounded`, `getGroundY`, `getGroundedState`, `applyJump`, `applyDash`, `applySlide`, `applyKnockback`, `resolveImpact` | PlayerController, physics-worker, RemotePlayer (via keysFromServerData), BotPlayer |
| `jumpStateMachine.js` | `src/shared/jumpStateMachine.js` | `stepJumpState`, `createInitialJumpState`, `resetJumpState`, `JUMP_PHASES` | PlayerController, physics-worker, botBrain |
| `playerConfig.js` | `src/config/playerConfig.js` | `PLAYER_BASELINE`, `POWERUP_DURATIONS`, `POWERUP_EFFECTS`, `PLAYER_ACTIONS`, `getPowerUpEffect`, `getActionIntensity`, `canUseDash`, `shouldEndDash`, `getDashConfig`, `getMaxJumps` | PlayerController, physics-worker, botBrain, botSteering |

### Movement Conventions Problem (Critical Seam)

**Three divergent rotation→direction mappings with ZERO adapters:**

1. **Client (characterControl.computeVelocity):**
   ```js
   // forward = -sin(rot), -cos(rot)  (negative Z)
   const vx = (nx * cos + nz * sin) * speed;
   const vz = (-nx * sin + nz * cos) * speed;
   ```

2. **Server (physics-worker.mjs):** Same as client

3. **Bot Steering (botSteering.js):** **INVERTED**
   ```js
   // rot = atan2(-normX, -normZ) → forward = sin(rot), cos(rot) (positive Z)
   rot = Math.atan2(-normX, -normZ);
   facingRot = Math.atan2(normX, normZ);
   ```

**Impact:** Bots move in opposite direction convention from players. This is a bug waiting to happen.

---

## Hook Extraction Targets (4 Movement Hooks)

### 1. usePlayerMovement
**Current location in PlayerController:** Lines ~850-950 (input aggregation + computeVelocity)
**Dependencies:** `characterControl.computeVelocity`, `getWalkSpeed`, `getSprintSpeed`, `PLAYER_BASELINE`
**Inputs:** `keys`, `mobileInput`, `gamepad`, `rotationY`, `walkingInput`, `isDashing`, `menuOpen`
**Outputs:** `{ moveX, moveZ, walkingInput, jumpingInput, slidingInput, dashInput }`

### 2. useJumpController
**Current location in PlayerController:** Lines ~1150-1220 (jumpInput prep + stepJumpState + UI sync)
**Dependencies:** `jumpStateMachine.stepJumpState`, `createInitialJumpState`, `resetJumpState`, `soundManager`
**Inputs:** `currentlyGrounded`, `veryCloseToGround`, `jumpingInput`, `walkingInput`, `moveDir`, `currentVelocity`, `animConfig`, `powerUp`, `delta`
**Outputs:** `{ jumpPhase, jumpCount, jumpTransitionId, applyPhysicsJump, physicsJumpVelocity, soundTrigger, jumpTransitionIdIncrement }`
**State:** Owns `jumpState` ref (mutated by stepJumpState)

### 3. useDashController
**Current location in PlayerController:** Lines ~950-1030 (dash activation, timer, visual, sound, blur)
**Dependencies:** `playerConfig.canUseDash`, `getDashConfig`, `shouldEndDash`, `soundManager`, `useGameStore` (setDashBlur, triggerRipple)
**Inputs:** `dashInput`, `prevDashInput`, `isDashing`, `dashCooldown`, `rotationY`, `rigidBodyRef`, `playerGroupRef`, `delta`, `powerUp`
**Outputs:** `{ isDashing, isDashingVisual, dashDir, dashStartPos, dashCooldown, activateDash, updateDash }`
**State:** `isDashing` (ref), `isDashingVisual` (state), `dashCooldown` (ref), `dashDir` (ref), `dashStartPos` (ref), `dashSoundRef` (ref), `dashFadeRef` (ref)

### 4. useSlideController
**Current location in PlayerController:** Lines ~1030-1150 (slide activation, duration scaling, cooldown, sound fade)
**Dependencies:** `playerConfig.getSlideSpeed`, `getPowerUpEffect`, `soundManager`, `audioFlag`
**Inputs:** `slidingInput`, `isSliding`, `currentlyGrounded`, `moving`, `walkingInput`, `slideCooldown`, `rigidBodyRef`, `playerGroupRef`, `delta`, `powerUp`, `audioFlag`
**Outputs:** `{ isSliding, slideTimer, slideCooldown, intendedSlideDuration, activateSlide, updateSlide }`
**State:** `isSliding` (state), `slideTimer` (ref), `slideSoundRef` (ref), `slideFadeRef` (ref), `slideCooldown` (ref), `intendedSlideDuration` (ref)

---

## Test Infrastructure

**Existing Tests:**
- `src/components/Player/PlayerController.test.js` - exists but likely integration-style
- `src/shared/jumpStateMachine.test.js` - unit tests for jump state machine
- `src/shared/characterControl.test.js` - may exist

**Test Framework:** Vitest (npm run test)
**Test Location:** `tests/` directory + co-located `.test.js` files

---

## Migration Constraints

1. **No JSX changes** - PlayerController still returns same JSX
2. **Props unchanged** - `sendUpdate`, `rigidBodyRef` still passed to PlayerController
3. **Store selectors** - Hooks will need access to store (pass as params or use selectors)
4. **Rapier access** - Hooks need `rigidBodyRef`, `world`, `rapier` from useRapier()
5. **SoundManager** - Global singleton, can be imported directly
6. **Sequential dependency** - Each plan assumes previous hook extracted and tested

---

## Architecture Vocabulary (from improve-codebase-architecture)

- **Module** - Each hook is a module with single responsibility
- **Interface** - Input object → Output object (pure where possible)
- **Depth** - Hook encapsulates all refs/state for its concern
- **Seam** - Hook boundary where PlayerController connects
- **Adapter** - `movementConventions.js` for rotation→direction mapping
- **Leverage** - Hooks reusable for bots, replay, testing
- **Locality** - All jump/dash/slide refs in one place
- **Deletion Test** - Each hook passes (deleting concentrates complexity)