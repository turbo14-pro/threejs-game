# Architecture Audit Report

**Generated:** 2026-12-16  
**Scope:** Full codebase audit using `improve-codebase-architecture` skill and `architecture.md` rules  
**Non-goal:** No implementation — audit only

---

## Executive Summary

The codebase implements a 3D multiplayer game with React Three Fiber, Rapier physics, and a custom WebSocket server. While functional, it exhibits **significant architectural friction** concentrated in four monolithic modules that violate the **deletion test** (deleting them would concentrate complexity, not move it). These modules are shallow — their interfaces are nearly as complex as their implementations — and they lack **locality** (related logic is scattered) and **leverage** (changes require touching multiple files).

---

## Top 5 Deepening Opportunities

### 1. PlayerController.jsx — The God Component (2000+ lines)

**Files:** `src/components/Player/PlayerController.jsx`

**Problem:** Single component handles:
- Physics body management (RigidBody, CapsuleCollider)
- Input aggregation (keyboard, mobile, gamepad)
- Movement logic (walk, sprint, jump, double-jump, dash, slide)
- Jump state machine (launch/air/land/doublejump)
- Camera system (3rd person, collision avoidance, rubber-banding)
- Networking (input broadcast, position broadcast, reconciliation history)
- Server reconciliation (snap, re-simulate unacknowledged inputs)
- Collision handling (slide impact, knockback, TinCan, bot interactions)
- Sound management (footsteps, slide, dash, jump, land, hit, metal-hit)
- Animation state sync (PlayerModel props)
- Power-up effects (speed, jump, dash, slide multipliers)
- Teleport/respawn logic
- Kill plane / boundary checks

**Why it's shallow:** The interface (props: `sendUpdate`, `rigidBodyRef`) exposes almost nothing. All complexity is internal. The **deletion test**: deleting this file would concentrate 15+ concerns into one place — a clear "yes, concentrates" signal.

**Solution:** Deepen into a **PlayerController module** with clear seams:
```
src/components/Player/
├── PlayerController.jsx           # Thin orchestrator (~100 lines)
├── movement/
│   ├── useMovementInput.js        # Input aggregation (keyboard/mobile/gamepad)
│   ├── useJumpStateMachine.js     # Jump phase logic (launch/air/land/doublejump)
│   ├── useDashSlide.js            # Dash + slide mechanics
│   └── computeVelocity.js         # Pure velocity math (already in shared/)
├── camera/
│   ├── useThirdPersonCamera.js    # Camera logic (collision, rubber-band, zoom)
│   └── useCameraInput.js          # Mouse/touch/gamepad camera input
├── networking/
│   ├── useInputBroadcaster.js     # Input broadcast + sequence tracking
│   ├── useReconciliation.js       # Server reconciliation (snap + re-simulate)
│   └── usePositionBroadcaster.js  # Legacy position broadcast (bridge)
├── collision/
│   ├── useSlideImpact.js          # Slide collision + knockback
│   ├── useVictimKnockback.js      # Victim-side knockback
│   └── useTinCanCollision.js      # TinCan specific logic
├── audio/
│   └── usePlayerAudio.js          # All sound playback (footsteps, impacts, etc.)
└── animation/
    └── useAnimationState.js       # Animation props for PlayerModel
```

**Benefits:**
- **Locality:** Each concern lives in one file; bugs in jump logic don't require reading camera code
- **Leverage:** Changing dash mechanics touches one file, not a 2000-line component
- **Testability:** Pure functions (velocity, jump state) can be unit-tested in isolation
- **AI-navigability:** An agent can find "jump logic" in `useJumpStateMachine.js` instead of searching 2000 lines

**Recommendation Strength:** **Strong** — highest friction, most changes, hardest to navigate

---

### 2. ws-server.js — The Server Monolith (1100+ lines)

**Files:** `server/ws-server.js`

**Problem:** Single file handles:
- WebSocket server lifecycle (connection, message, close, error)
- Client state management (sequence tracking, skin, username)
- Bot AI loop (30Hz decision tick, target selection, power-up targeting)
- Bot spawning/respawning (deterministic names, position initialization)
- Match phase & timer (BATTLE/LOBBY/PREMATCH/DROP, 300s/30s cycles)
- TinCan initialization (deterministic seed 43, respawn on phase change)
- Power-up spawn loop (broadcast to clients)
- Obstacle management (cereal boxes from seed 42)
- Snapshot broadcasting (culling, delta compression, change detection)
- Message routing (input, pos, addBot, addTinCan, impact, collectPowerUp, setMatchPhase, timer_tick, ping)

**Why it's shallow:** The file *is* the server. No internal seams. The **deletion test**: deleting it would concentrate all server concerns — "yes, concentrates."

**Solution:** Deepen into a **Server module** with clear seams:
```
server/
├── index.js                       # Entry point, wires modules together (~50 lines)
├── ws/
│   ├── WebSocketServer.js         # WS lifecycle, client map, message routing
│   ├── ClientManager.js           # Client state (sequence, skin, username)
│   └── MessageRouter.js           # Message type → handler mapping
├── match/
│   ├── MatchPhaseManager.js       # Phase transitions, timer, tinCan respawn
│   └── TimerBroadcaster.js        # Timer tick broadcast
├── bot/
│   ├── BotManager.js              # Bot spawn/respawn, name persistence
│   ├── BotAILoop.js               # 30Hz decision tick, target selection
│   └── BotReconciliation.js       # Bot input sequence tracking
├── snapshot/
│   ├── SnapshotBroadcaster.js     # Per-viewer culling, delta compression
│   ├── DeltaCompressor.js         # Bot delta compression logic
│   └── ChangeDetector.js          # Hash-based change detection
├── powerup/
│   └── PowerUpSpawnLoop.js        # Spawn loop + broadcast
└── world/
    ├── ObstacleManager.js         # Cereal boxes (seed 42)
    └── TinCanManager.js           # TinCan init (seed 43), respawn
```

**Benefits:**
- **Locality:** Bot AI changes don't touch WebSocket code
- **Leverage:** Adding a new message type only touches `MessageRouter.js`
- **Testability:** `MatchPhaseManager`, `DeltaCompressor` are pure and testable
- **AI-navigability:** "How does bot respawning work?" → `BotManager.js`

**Recommendation Strength:** **Strong** — server is the authoritative source of truth; changes here are high-risk

---

### 3. physics-worker.mjs — The Physics Monolith (1100+ lines)

**Files:** `server/physics-worker.mjs`

**Problem:** Single worker handles:
- Rapier world initialization (gravity, floor, lobby platform)
- Player body management (add/remove/teleport)
- Bot body management (add, spawn points, fall detection)
- TinCan physics (20 dynamic cylinders, respawn logic)
- Obstacle colliders (cereal boxes with rotation)
- Input processing (buffer by tick, sequence validation)
- Jump/dash/slide/knockback physics application
- Jump phase tracking (launch/air/land for humans + bots)
- Collision event processing (slide impact detection, knockback)
- TinCan simulation (gravity, respawn)
- Bot animation state computation (authoritative)
- Snapshot generation (all players + tinCans, 60Hz)

**Why it's shallow:** The worker *is* the physics simulation. No internal seams. **Deletion test**: "yes, concentrates."

**Solution:** Deepen into a **PhysicsWorker module**:
```
server/physics-worker/
├── index.mjs                      # Entry, message routing, simulation loop (~50 lines)
├── world/
│   ├── WorldSetup.mjs             # Rapier init, floor, lobby platform
│   ├── ObstacleColliders.mjs      # Cereal box colliders with rotation
│   └── TinCanPhysics.mjs          # TinCan bodies, simulation, respawn
├── entities/
│   ├── PlayerBodyManager.mjs      # Player add/remove/teleport/input
│   ├── BotBodyManager.mjs         # Bot add, spawn points, fall detection
│   └── EntityRegistry.mjs         # Unified player/bot/tinCan lookup
├── simulation/
│   ├── InputProcessor.mjs         # Input buffer, sequence validation
│   ├── MovementPhysics.mjs        # Jump/dash/slide/knockback application
│   ├── JumpPhaseTracker.mjs       # Launch/air/land for humans + bots
│   └── CollisionHandler.mjs       # Slide impact, knockback, event drain
└── snapshot/
    └── SnapshotBuilder.mjs        # Player + tinCan snapshot generation
```

**Benefits:**
- **Locality:** Collision logic separate from input processing
- **Leverage:** Changing jump physics only touches `MovementPhysics.mjs`
- **Testability:** `JumpPhaseTracker`, `InputProcessor` are pure logic
- **AI-navigability:** "How does slide knockback work?" → `CollisionHandler.mjs`

**Recommendation Strength:** **Strong** — physics is authoritative; bugs here desync all clients

---

### 4. useGameStore.js — The God Store (800+ lines)

**Files:** `src/store/useGameStore.js`

**Problem:** Single Zustand store holds:
- Game state (state, networkStatus, phase, countdown, timer, latency, serverTick)
- Audio state (master/ambient/sfx/music volume, reverb, currentTrack)
- Player state (username, position, skin, health, stats, animations, achievements)
- Technical/input (teleportCount, respawnCount, mobileInput, cameraInput, pendingTeleportTarget)
- Multiplayer (remotePlayers, wsRef, lastServerState)
- TinCan state (tinCans map, set/update/remove)
- CPU Bots (botNames, bots array, botCount, botDifficulty, matchScore)
- Visual settings (performancePreset, 15+ individual settings)
- Debug categories (Set, set/isEnabled)
- Effects (dashBlur, playerIsMoving, shockwaves pool, rippleTimer, slideImpactTimer, debugRipple, knockback)
- Power-ups (powerUp, powerUps array, coinCount, notification)
- Persistence (partialize, onRehydrate, migrate)

**Why it's shallow:** The store *is* the entire client state. No domain boundaries. **Deletion test**: "yes, concentrates."

**Solution:** Split into **domain stores** with a thin root store:
```
src/store/
├── index.js                       # Re-exports all stores, provides useGameStore facade
├── gameStore.js                   # Game phase, timer, network status, serverTick
├── audioStore.js                  # All volume, reverb, currentTrack
├── playerStore.js                 # Username, position, skin, health, stats, animations
├── inputStore.js                  # Mobile input, camera input, teleport/respawn
├── multiplayerStore.js            # Remote players, wsRef, lastServerState
├── tinCanStore.js                 # TinCan map + CRUD
├── botStore.js                    # Bot roster, names, matchScore (fixed 3 bots)
├── settingsStore.js               # Performance preset, 15+ visual settings
├── debugStore.js                  # Debug categories
├── effectsStore.js                # Dash blur, shockwaves, ripple, knockback
├── powerUpStore.js                # Active power-up, power-up coins, notifications
└── persistence.js                 # partialize, onRehydrate, migrate logic
```

**Benefits:**
- **Locality:** Audio changes don't re-render bot components
- **Leverage:** Adding a new visual setting only touches `settingsStore.js`
- **Testability:** Each store testable in isolation
- **AI-navigability:** "Where is master volume?" → `audioStore.js`

**Recommendation Strength:** **Worth exploring** — Zustand supports multiple stores; migration is mechanical but large

---

### 5. botBrain.js — The Bot Decision Monolith (700+ lines)

**Files:** `server/botBrain.js`

**Problem:** Single file handles:
- Personality generation (deterministic from name)
- Mind state creation (mode, waypoint, evade style, slide latch, jump tracking)
- State machine (EXPLORE, ATTACK, EVADE, COLLECT)
- Attack resolution (slide latch, velocity-aware jump, target beyond player)
- Evade resolution (3 styles: keepDistance, circle, breakLos + bot separation)
- Explore resolution (waypoint picking, obstacle clearance, bot separation)
- Jump phase tracking (mirrors physics worker, uses serverTick)
- Power-up targeting (view cone, distance, seeded chance)
- Near-miss / hit reaction (rising-edge trackers)
- Decision entry point (`decideBotAction`)

**Why it's shallow:** The brain *is* the decision logic. **Deletion test**: "yes, concentrates."

**Solution:** Deepen into a **BotBrain module**:
```
server/bot/
├── index.js                       # Exports decideBotAction, createBotMind
├── personality.js                 # createBotPersonality, trait derivation
├── mind.js                        # createBotMind, state structure
├── modes/
│   ├── attackMode.js              # enterAttack, resolveAttack
│   ├── evadeMode.js               # enterEvade, resolveEvade, computeEvadeTarget
│   ├── exploreMode.js             # resolveExplore, pickWaypoint
│   └── collectMode.js             # Power-up targeting logic
├── reactions/
│   ├── hitReaction.js             # Rising-edge hit → attack/evade
│   └── nearMissReaction.js        # Rising-edge near-miss → counter-attack
├── jumpTracking.js                # Jump phase tracking (serverTick authoritative)
└── utils.js                       # distanceBetween, normalize2, clamp01, etc.
```

**Benefits:**
- **Locality:** Evade styles in one file; attack logic in another
- **Leverage:** Adding a new evade style only touches `evadeMode.js`
- **Testability:** Each mode testable with mocked mind/state
- **AI-navigability:** "How does breakLos work?" → `evadeMode.js`

**Recommendation Strength:** **Worth exploring** — bot AI is complex but changes less frequently

---

## Cross-Cutting Concerns

### Duplicate Logic (Violates DRY / Single Source of Truth)

| Logic | Locations | Should Live In |
|-------|-----------|----------------|
| Cereal box placement (seed 42) | `Arena.jsx`, `ws-server.js`, `physics-worker.mjs`, `useGameStore.js` (spawnPlayerAtRandomLocation) | `src/shared/worldGeneration.js` |
| TinCan placement (seed 43) | `ws-server.js`, `physics-worker.mjs` | `src/shared/worldGeneration.js` |
| Capsule collider geometry (halfHeight=1.5, radius=1) | `PlayerController.jsx`, `RemotePlayer.jsx`, `physics-worker.mjs` | `src/shared/characterConstants.js` |
| Jump phase constants (launch/air/land ticks) | `PlayerController.jsx`, `physics-worker.mjs`, `botBrain.js` | `src/shared/jumpConstants.js` |
| Power-up durations/effects | `playerConfig.js`, `powerUpEffects.js`, `physics-worker.mjs` | `src/config/powerUpConfig.js` (single source) |
| Bot spawn constants (BOT_SPAWN_Y, radius) | `physics-worker.mjs`, `ws-server.js` (implicit) | `src/shared/botConstants.js` |

### Missing Seams (Hypothetical → Real)

Per the skill: "one adapter = hypothetical seam, two = real seam." These areas have **zero adapters** — they're hardcoded:

1. **Character movement** — `characterControl.js` is used by PlayerController, RemotePlayer (via keysFromServerData), BotPlayer, physics-worker. **Good** — this is a real seam (3+ adapters).

2. **Bot steering** — `botSteering.js` used by ws-server.js only. **Hypothetical** — physics-worker doesn't use it (has inline movement). Should be shared.

3. **Snapshot format** — Defined implicitly in physics-worker, consumed in RemotePlayer, ws-server (delta compression). **No shared types** — TypeScript interfaces would make this a real seam.

4. **Collision groups/masks** — Hardcoded `0x00010001`, `0x0002ffff` in multiple files. Should be in `src/shared/collisionGroups.js`.

---

## AI-Navigability Pain Points

| Task | Current Friction | After Deepening |
|------|------------------|-----------------|
| "Find jump logic" | Search 2000-line PlayerController | Open `useJumpStateMachine.js` |
| "Change dash cooldown" | Search PlayerController + playerConfig | Open `useDashSlide.js` + config |
| "Add new bot evade style" | Read 700-line botBrain.js | Add to `evadeMode.js` |
| "Fix TinCan respawn" | Search ws-server + physics-worker | Open `TinCanPhysics.mjs` |
| "Adjust camera collision" | Search PlayerController camera section | Open `useThirdPersonCamera.js` |
| "Change power-up duration" | Search playerConfig + powerUpEffects + physics-worker | Open `powerUpConfig.js` |
| "Debug bot jump phase" | Search botBrain + physics-worker | Open `jumpTracking.js` |

---

## Recommendation Priority

| Priority | Candidate | Effort | Risk | Impact |
|----------|-----------|--------|------|--------|
| 1 | **PlayerController.jsx** | High | Medium | **Highest** — touched most often, hardest to debug |
| 2 | **ws-server.js** | High | High | **High** — server bugs affect all players |
| 3 | **physics-worker.mjs** | High | High | **High** — physics bugs desync everyone |
| 4 | **useGameStore.js** | Medium | Low | **Medium** — improves re-render perf, DX |
| 5 | **botBrain.js** | Medium | Low | **Medium** — bot AI changes infrequently |

---

## Next Steps

Per the skill process: **Present this report, then ask which candidate to explore first.** The grilling loop will:
1. Walk constraints/dependencies for the chosen candidate
2. Define the deepened module's interface (seam)
3. Identify what sits behind the seam
4. Determine what tests survive
5. Update `GLOSSARY.md` with any new domain terms
6. Optionally record an ADR if the decision is load-bearing

**Which candidate would you like to explore first?**