# Jump State Machine Audit: PlayerController vs botBrain vs physics-worker

**Date:** 2026-12-16  
**Gold Standard:** `PlayerController.jsx` (client-authoritative, frame-perfect)  
**Deviations:** `botBrain.js` (server AI, 30Hz), `physics-worker.mjs` (server physics, 60Hz)

---

## Executive Summary

**PlayerController is the only correct implementation.** Both `botBrain.js` and `physics-worker.mjs` have significant deviations that cause:
- Incorrect jump phase transitions (missing `veryCloseToGround` check for landing)
- Wrong double-jump logic (missing `prevJumpingInput` rising-edge detection)
- Different timing constants (ticks vs ms vs frames)
- Missing dynamic liftoff trigger (frame 6 = 0.2s snappy feedback)
- No `jumpLock` for animation state preservation

---

## State Machine Comparison

### PlayerController (Gold Standard) — 5 Phases

```
┌─────────────┐     jumpingInput + grounded     ┌──────────┐
│    none     │ ──────────────────────────────► │  launch  │
└─────────────┘                                 └────┬─────┘
       ▲                                            │
       │         jumpTimer <= 0                     │ physicsJumpTriggered
       │         (launchFrames/30)                  │ at frame 6 (triggerTime)
       │                                            ▼
       │         ┌──────────┐     !grounded      ┌──────────┐
       └──────── │   air    │ ◄────────────────── │  launch  │
                └────┬─────┘                     └──────────┘
                     │
         ┌───────────┼───────────┐
         │           │           │
    jumpingInput  grounded     grounded
    + rising-edge  + vy<=0.1    (fall off ledge
    + jumpCount<   + veryClose  mid-launch)
    maxJumps-1     ToGround
         │           │           │
         ▼           ▼           ▼
    ┌─────────┐ ┌────────┐ ┌──────────┐
    │doublejump│ │  land  │ │   air    │
    └────┬────┘ └────┬───┘ └────┬─────┘
         │           │           │
    jumpTimer    jumpTimer    (stay in air)
    <= 0         <= 0
         │           │
         ▼           ▼
        air        none
```

**Phases:** `none` → `launch` → `air` → `land` → `none`  
**Double-jump:** `air`/`launch`/`doublejump` → `doublejump` → `air`

---

### botBrain.js — 5 Phases (But Wrong Transitions)

```javascript
// PROBLEM 1: No veryCloseToGround check for landing
if ((mind.jumpPhase === "air" || mind.jumpPhase === "doublejump") && velocity.y <= 0.1) {
    mind.jumpPhase = "land";  // WRONG: triggers on ANY downward velocity, not near ground
}

// PROBLEM 2: Uses ms constants, not frame-accurate
const JUMP_LAUNCH_MS = 33;  // Should be: (launchFrames - 6) / 30
const JUMP_LAND_MS = 33;    // Should be: landFrames / (30 * 1.6)

// PROBLEM 3: No rising-edge detection for double jump
// Just checks: dist <= ATTACK_JUMP_RANGE + rng() < jumpChance
// Missing: !prevJumpingInput.current

// PROBLEM 4: No jumpLock for animation state
// Missing: jumpLock.current = {sprint: !walkingInput, dir: moveDir}

// PROBLEM 5: No dynamic liftoff trigger
// Physics worker applies jump immediately; botBrain doesn't control physics
```

---

### physics-worker.mjs — 5 Phases (But Wrong Transitions)

```javascript
// PROBLEM 1: No veryCloseToGround check for landing
} else if (p.jumpPhase === "air" && playerIsGrounded) {
    p.jumpPhase = "land";  // WRONG: triggers on grounded, not "very close"
}

// PROBLEM 2: Jump count logic differs
if (playerIsGrounded) {
    p.jumpCount = 1;  // Grounded jump = 1 (correct)
} else {
    p.jumpCount++;    // Air jump increments (correct)
}
// But: no maxJumps from power-up for bots (only humans)

// PROBLEM 3: Bot jump detection is heuristic, not input-driven
if (p.jumpPhase === "none" && !botIsGrounded && vel.y > 0.1) {
    p.jumpPhase = "launch";  // Detects jump by velocity, not input
    p.jumpCount = 1;
}

// PROBLEM 4: No double-jump support for bots
// Bot jump phase tracking only handles: launch → air → land → none
// Missing: doublejump phase entirely

// PROBLEM 5: Uses tick constants, not frame-accurate
const JUMP_LAUNCH_TICKS = 2;  // ~33ms at 60Hz
const JUMP_LAND_TICKS = 2;    // ~33ms at 60Hz
// Should derive from animConfig.launchFrames / 30
```

---

## Detailed Deviation Matrix

| Aspect | PlayerController (Gold) | botBrain.js | physics-worker.mjs |
|--------|------------------------|-------------|-------------------|
| **Timebase** | `delta` (frame-accurate) | `now` (ms, wall-clock) | `serverTick` (60Hz ticks) |
| **Launch trigger** | `jumpingInput + grounded + |vy|<2` | `rng() < jumpChance` (random) | `jumpRequested` (client input) |
| **Launch duration** | `config.launchFrames / 30` (from JSON) | `JUMP_LAUNCH_MS = 33` (hardcoded) | `JUMP_LAUNCH_TICKS = 2` (hardcoded) |
| **Dynamic liftoff** | Frame 6: `triggerTime = max(0.05, (launchFrames-6)/30)` | ❌ Missing | ❌ Missing |
| **Liftoff velocity** | `y: 38` (grounded) / `y: 30` (air) | N/A (doesn't apply physics) | `getJumpVelocity()` / `getAirJumpVelocity()` |
| **Air entry** | `jumpTimer <= 0` | `authoritativeNow - jumpPhaseTick >= JUMP_LAUNCH_MS` | `serverTick - jumpPhaseTick >= JUMP_LAUNCH_TICKS` |
| **Landing condition** | `grounded + vy<=0.1 + veryCloseToGround` | `grounded + vy<=0.1` (NO veryCloseToGround) | `air + grounded` (NO veryCloseToGround) |
| **Land duration** | `landFrames / (30 * 1.6)` (from JSON) | `JUMP_LAND_MS = 33` (hardcoded) | `JUMP_LAND_TICKS = 2` (hardcoded) |
| **Land → none** | `jumpTimer<=0 OR (moving + grounded)` | `authoritativeNow - jumpPhaseTick >= JUMP_LAND_MS` | `serverTick - jumpPhaseTick >= JUMP_LAND_TICKS` |
| **Double-jump trigger** | `jumpingInput + !prevJumpingInput + jumpCount<maxJumps-1` | `rng() < jumpChance` (random, no rising-edge) | ❌ Not implemented for bots |
| **Double-jump velocity** | `y: 35` | N/A | N/A |
| **Double-jump duration** | `max(doubleJumpDuration, frames/30)` from JSON | `DOUBLE_JUMP_DURATION = 200ms` (hardcoded) | N/A |
| **Jump count reset** | `grounded → setJumpCount(0)` | `grounded → mind.jumpCount = 0` | `grounded + phase=none → p.jumpCount = 0` |
| **Jump count on launch** | Grounded: implicit 1, Air: increment | N/A | Grounded: 1, Air: increment |
| **Animation lock (jumpLock)** | `{sprint: !walkingInput, dir: moveDir}` on phase change | ❌ Missing | ❌ Missing |
| **Sound triggers** | launch/land/jump (double) at exact phase transitions | ❌ No sounds | ❌ No sounds |
| **Power-up maxJumps** | `getMaxJumps(powerUp)` — bronze=3, silver=4, gold=5, diamond=6 | ❌ Not checked | Only for humans: `POWERUP_EFFECTS.jump[rarity].jumpCount` |

---

## Critical Bugs in Non-Gold Implementations

### Bug 1: Premature Landing (botBrain + physics-worker)

**PlayerController:**
```javascript
// Only land if VERY CLOSE to ground (impactHit from ShapeCast)
if (currentVelocity.y <= 0.1 && veryCloseToGround) {
    currentPhase = "land";
}
```

**botBrain/physics-worker:**
```javascript
// Lands on ANY grounded contact, even if falling from height
if (velocity.y <= 0.1) {  // or playerIsGrounded
    jumpPhase = "land";
}
```

**Impact:** Bots/remote players trigger "land" animation mid-fall, then immediately "air" again — visual glitch.

---

### Bug 2: Double-Jump Not Working for Bots (physics-worker)

**PlayerController:** Full double-jump support with rising-edge detection, configurable maxJumps from power-up.

**physics-worker:** 
```javascript
// Bot jump tracking ONLY handles: launch → air → land → none
// NO doublejump phase in the bot tracking block!
if (p.isBot) {
    // ... only launch/air/land/none transitions
}
```

**Impact:** Bots can never double-jump, even with jump power-up.

---

### Bug 3: No Dynamic Liftoff (botBrain + physics-worker)

**PlayerController:** Applies physics jump at **frame 6** (0.2s) regardless of total launch frames — snappy feel.

**Others:** Apply jump immediately or at fixed tick/ms — feels sluggish or floaty.

---

### Bug 4: Animation State Desync (botBrain + physics-worker)

**PlayerController:** `jumpLock` preserves `{sprint, dir}` at jump start for correct animation.

**Others:** No equivalent — remote players/bots show wrong animation (run vs walk jump).

---

### Bug 5: Hardcoded Timing vs Data-Driven (botBrain + physics-worker)

**PlayerController:** All durations from `animConfig` (JSON):
- `launchFrames` → `launchFrames / 30`
- `landFrames` → `landFrames / (30 * 1.6)`
- `doublejump.frames` → `frames / 30`

**Others:** Hardcoded constants (33ms, 2 ticks, 200ms) — don't match art.

---

## Root Cause: Missing Shared Jump Constants

The gold standard logic lives **only in PlayerController**. The constants and formulas should be in `src/shared/`:

```javascript
// src/shared/jumpConstants.js (PROPOSED)
export const JUMP_PHASES = Object.freeze(["none", "launch", "air", "land", "doublejump"]);

export function getLaunchDuration(animConfig, isSprint) {
    const config = isSprint ? animConfig.run_jump : animConfig.jump;
    return config.launchFrames / 30;
}

export function getLandDuration(animConfig) {
    return (animConfig.jump?.landFrames || 10) / (30 * 1.6);
}

export function getDoubleJumpDuration(animConfig, isBack) {
    const config = isBack ? animConfig.doublejump_back : animConfig.doublejump;
    const frames = config?.frames || 15;
    return Math.max(PLAYER_BASELINE.movement.doubleJumpDuration, frames / 30);
}

export function getLiftoffTriggerTime(animConfig, isSprint) {
    const config = isSprint ? animConfig.run_jump : animConfig.jump;
    return Math.max(0.05, (config.launchFrames - 6) / 30);
}

export function getLiftoffVelocity(isGrounded) {
    return isGrounded ? 38 : 30;  // y-velocity
}

export function getDoubleJumpVelocity() {
    return 35;  // y-velocity
}

export function getMaxJumpsFromPowerUp(powerUp) {
    // bronze=3, silver=4, gold=5, diamond=6
    // matches getMaxJumps in playerConfig
}
```

---

## Required Fixes (Priority Order)

### 1. physics-worker.mjs — Authoritative Physics Must Match Gold Standard

**Changes needed:**
- Add `veryCloseToGround` check (requires ShapeCast in worker)
- Implement double-jump for bots (track `prevJump`, rising-edge)
- Derive all timing from `animConfig` (pass from client or share JSON)
- Add dynamic liftoff at frame 6
- Track `jumpLock` equivalent for animation sync

**Blocker:** Worker doesn't have `animConfig` — needs to receive it or compute from shared JSON.

---

### 2. botBrain.js — AI Decision Layer Must Mirror Gold Standard

**Changes needed:**
- Replace random jump chance with proper double-jump logic
- Add `veryCloseToGround` awareness (needs ground distance from physics)
- Use shared `jumpConstants.js` for all durations
- Track `prevJumpingInput` equivalent for rising-edge
- Return `wantJump` only on rising-edge, not sustained

**Note:** botBrain doesn't apply physics — it only decides `wantJump`. The worker applies it. So botBrain must signal jump intent correctly.

---

### 3. Create Shared Module: `src/shared/jumpStateMachine.js`

**Extract the pure state machine from PlayerController:**

```javascript
// Input: { grounded, veryCloseToGround, jumpingInput, prevJumpingInput, 
//          currentVelocity, animConfig, walkingInput, powerUp, jumpCount }
// Output: { phase, jumpCount, jumpTimer, physicsJumpTriggered, jumpLock, 
//           wantPhysicsJump, jumpVelocity, soundTrigger }
```

This becomes the **single source of truth** for all three contexts.

---

## Migration Path

```
Phase 1: Create src/shared/jumpConstants.js
         Extract all timing formulas, velocities, phase names

Phase 2: Create src/shared/jumpStateMachine.js  
         Pure function: stepJumpState(input) → output
         Unit test with PlayerController's exact sequences

Phase 3: Refactor PlayerController to use jumpStateMachine.js
         Verify zero behavior change (gold standard preserved)

Phase 4: Refactor physics-worker.mjs to use jumpStateMachine.js
         Pass animConfig (from client welcome or shared JSON)
         Add veryCloseToGround via ShapeCast
         Enable double-jump for bots

Phase 5: Refactor botBrain.js to use jumpStateMachine.js
         Only for phase tracking (not physics application)
         Return wantJump on rising-edge only
```

---

## Test Cases to Validate Gold Standard

| Scenario | Expected Phase Sequence |
|----------|------------------------|
| Ground jump, no movement | none → launch → air → land → none |
| Ground jump, moving | none → launch → air → land → none |
| Run jump (sprint) | none → launch(run_jump) → air → land → none |
| Double jump (air) | air → doublejump → air |
| Double jump (launch) | launch → doublejump → air |
| Fall off ledge mid-launch | launch → air (liftoff still triggers) |
| Land on slope (veryCloseToGround) | air → land → none |
| Land far from ground (bug) | air → (no land) → air |
| Jump power-up (gold=5 jumps) | 5 jumps max before grounded reset |

---

## Recommendation

**PlayerController's jump state machine is the only correct implementation.** 

The deviations in `botBrain.js` and `physics-worker.mjs` are not minor — they cause visible bugs (premature land animation, no double-jump for bots, wrong timing, animation desync).

**Immediate action:** Extract the state machine to `src/shared/jumpStateMachine.js` and make all three consumers use it. This is the highest-leverage fix in the codebase — it touches player feel, bot behavior, and network sync simultaneously.