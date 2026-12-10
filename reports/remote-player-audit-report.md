# Remote Player Control Audit Report

## File Function Analysis

### 1. `src/components/Player/BotAI.jsx`
**PURE HECKETIC LOGIC FOR CPU OPPONENTS**
- Deliberately framework-free for unit testing and reuse
- Produces `mobileInput`-shaped objects: `{ x, y, jump, sprint, slide, dash }`
- Exports `BOT_TUNING` constants and `TAG_COOLDOWN`
- Contains `BOT_COMBAT` constants and `getBotPowerUpCombatBoost()` function
- Contains `resolveImpact()` and `advanceBotJump()` functions
- **Key exports**: `BOT_DIFFICULTY`, `BOT_NAME_POOL`, `randomBotName`, `pickRandomBotNames`, `normalizeBotCount`, `buildBotRoster`, `BOT_TUNING`, `TAG_COOLDOWN`

### 2. `src/components/Player/BotPlayer.jsx`
**REACT COMPONENT - CPU OPPONENT RENDERER AND PHYSICS**
- Renders CPU opponent using Three.js + Rapier physics
- Uses kinematic movement (not full character controller) to avoid conflicts with PlayerController
- Brain produces `mobileInput` shape consumed by PlayerController
- **Key features**: 
  - Uses `BOT_GRAVITY = 90.81` (matches GameCanvas)
  - Speeds: `BOT_SPRINT_SPEED = 22`, `BOT_WALK_SPEED = 11`
  - Capsule collider with `CAPSULE_HALF_HEIGHT = 1.5`, `CAPSULE_RADIUS = 1`
  - `BODY_OFFSET_Y = 2.5`, `MAX_STICK_DOWN = 0.6`
  - `GROUND_BALL_RADIUS = 0.5`, `WALL_CAST_GAP = 0.12`
  - `RESPAWN_FLOOR_Y = -80`, `ELIMINATION_FLOOR_Y = -6`
  - `MAX_TARGET_HEIGHT_DIFF = 6`
- **Dependencies**: BotAI, botRegistry, PlayerModel, useGameStore, SoundManager

### 3. `src/components/Player/BotPlayers.jsx`
**BOT PLAYERS MANAGER - RENDERING ONLY**
- Mirrors RemotePlayers: only re-renders when ROSTER changes
- Never re-renders on per-frame movement or score updates
- Uses `useShallow` from zustand for performance
- **Diagnostic**: Logs botSnapshots entries on change
- **Render**: Maps botSnapshots to BotRenderer components with `interpolationFactor={0.15}`
- **Simple**: Subscribes to `botSnapshots` from game store, renders list

### 4. `src/components/Player/botRegistry.js`
**BOT REGISTRY - SHARED STATE MANAGEMENT**
- Module-level `Map` storing all bot APIs
- **Functions**:
  - `registerBot(id, api)` - Register bot for targeting
  - `unregisterBot(id)` - Remove bot
  - `getBotCandidates(excludeId)` - Get all bots as target candidates (excluding self, downed/eliminated)
  - `getBotVelocity(id)` - Get horizontal velocity
  - `damageBot(id, amount, from)` - Deliver hit to bot
  - `applyBotKnockback(id, dir, force)` - Push bot victim away (kinematic displacement)
  - `getBotPositions(excludeId, cx, cy, cz, radius)` - Get positions within radius (for power-up pickup)
  - `deliverPowerUp(id, category, rarity)` - Apply power-up buff
- **Pattern**: Mirrors `setLocalPlayerWorldPos / getLocalPlayerWorldPos` from PlayerController/PowerUpCoin

### 5. `src/components/Player/BotRenderer.jsx`
**BOT RENDERER - PURE RENDERER, NO PHYSICS/NO AI**
- Mirrors RemotePlayers: only re-renders when ROSTER changes
- **Pure renderer**: NO physics, NO AI
- Renders from server snapshots with interpolation for smooth movement
- **Interpolation**: `interpolationFactor = 0.15` for smooth movement
- **Renders**: PlayerModel + name tag (Billboard + Text)
- **Dependencies**: useGameStore, useThree, PlayerModel, Billboard, Text from @react-three/drei

### 6. `src/components/Player/PlayerController.jsx`
**PLAYER CONTROLLER - AUTHORITATIVE PHYSICS AND RECONCILIATION**
- **Main responsibilities**:
  - Handles local player input (keyboard, gamepad)
  - Physics movement using Rapier (impulses/forces)
  - 30Hz server reconciliation (authoritative snapshots)
  - Desync detection and correction
  - Footstep playback and sound effects
  - Dash, slide, jump mechanics
  - Power-up management
- **Key systems**:
  - `physicsAccumulator` gates velocity application at 30Hz
  - `netAccumulator` for network input handling
  - `inputHistory` tracks `{ tick, pos, input, camRot }`
  - `sentInputs` tracks sent inputs with sequence IDs
  - **Reconciliation**: Subscribes to `lastServerState`, snaps to server authority when desync > 0.3m
  - **Velocity correction**: Re-applies unacknowledged inputs after server snap
  - **Footsteps**: Tied to animation cycles, velocity-based playback rate
  - **Sounds**: slide sound fade, dash sound, step sounds with velocity-based rate
- **Dependencies**: Rapier, PlayerModel, useGameStore, characterControl.js, SoundManager, useGamepad

### 6. `src/components/Player/PlayerModel.jsx`
**PLAYER MODEL - ANIMATION AND RENDERING**
- **Core functionality**:
  - Loads GLTF models with animations
  - Animation mixer with state machine (idle, walk, run, slide, jump, doublejump)
  - Animation speed scaling based on actual velocity
  - Footstep timing synced to animation cycle
  - Contact shadow projection on ground
  - Shadow visibility based on world position (hides when falling off table)
- **Animation state machine**:
  - `idle`, `walk_for/back`, `run_for/back`, `slide`, `jump/loop/land`
  - `doublejump`, `doublejump_back`
  - Speed scaling: walk 0.5-1.0, run 1.0-1.5 based on velocity
  - Footsteps: left/right at cycle start/midpoint
- **Dependencies**: three, @react-three/drei, @react-three/SkeletonUtils, useGameStore

### 7. `src/components/Player/RemotePlayer.jsx`
**REMOTE PLAYER - SMOOTH MOVEMENT INTERPOLATION**
- **Core functionality**:
  - 50ms jitter buffer with 3 snapshots for LAN optimization
  - Interpolates position/rotation toward server snapshot positions
  - 30ms delay for LAN optimization
  - Velocity extrapolation when packets stall
  - Kinematic movement (not impulses) for desync resolution
- **Data flow**:
  1. Buffer new snapshots when data arrives
  2. Drop corrupt snapshots (NaN positions break WASM)
  3. Interpolate toward past position (30ms delay)
  4. Apply kinematic movement via `setNextKinematicTranslation`
  5. Ground-aware Y correction using `groundY`
- **Ground correction**: `targetPos.y = latest.groundY + 0.75` (capsule bottom on ground surface)
- **Name tag**: Bots show name, humans show username
- **Dependencies**: Rapier, PlayerModel, debugLog

### 8. `src/components/Player/RemotePlayers.jsx`
**REMOTE PLAYERS MANAGER - OPTIMIZED RENDERING**
- **Optimization**: Only re-renders when players JOIN or LEAVE
- Uses `useShallow` to only check ID keys, not per-frame movement
- **Wrapper**: `RemotePlayerDataWrapper` subscribes to specific player data by ID
- **Memoized**: Both `RemotePlayers` and `RemotePlayerDataWrapper` are memoized
- **Simple**: Maps remote player IDs to `RemotePlayer` components

---

## Duplicate Code Analysis

### Identified Duplicates

1. **BotRenderer vs RemotePlayers Pattern**
   - `BotPlayers.jsx` and `RemotePlayers.jsx` have identical structure
   - Both use `memo()` + `useShallow` + store subscription
   - Both map to renderer components (`BotRenderer` / `RemotePlayer`)
   - **Duplication level**: HIGH - identical pattern, different data sources

2. **Ground Y Correction Logic**
   - `RemotePlayer.jsx`: `targetPos.y = latest.groundY + 0.75`
   - PlayerController has separate ground handling
   - **Note**: Different approaches but same goal (ground correction)

3. **Animation State Machines**
   - `PlayerModel.jsx` has comprehensive animation state machine
   - `BotRenderer.jsx` simplistically passes anim data to `PlayerModel`
   - **Note**: Different complexity levels appropriate to their roles

### Legacy Code

1. **Old Ground Probe Logic (commented in BotPlayer.jsx)**
   - Comments reference "old mid-height ball probe" that "let a launched bot sail over box tops"
   - Indicates previous physics approach was changed
   - **Status**: Legacy, replaced by current capsule collider approach

2. **Old Animation System References**
   - Comments reference `meshphysical.glsl.js` and `emissive_fragment` chunk naming issues
   - Indicates Three.js version migration issues that were fixed
   - **Status**: Legacy, fixed in current code

3. **TEMP BOT LOCATION DIAGNOSTIC** blocks
   - Present in `RemotePlayer.jsx`, `BotPlayers.jsx`, `BotAI.jsx`
   - These are diagnostic blocks marked as "TEMP" but still present
   - **Status**: Should be cleaned up or moved to separate debug file

### Orphaned Code

1. **Unused imports in some files**
   - Check if all imports are actually used

2. **Unused constants**
   - `MAX_STEP = 0.05` in BotPlayer.jsx - verify usage
   - `WALL_CAST_GAP = 0.12`, `WALL_STOP_SKIN = 0.06` - verify usage

3. **Diagnostic code in production**
   - `debugLog("bot", ...)` calls in production code
   - Should be gated behind development environment check

---

## TDD Refactoring Plan

### Priority 1: Standardize Bot/Remote Player Pattern

**Goal**: Unify `BotPlayers`/`BotRenderer` pattern with `RemotePlayers`/`RemotePlayer`

**Changes needed**:
1. Extract common pattern into reusable hook or component
2. Ensure both use same interpolation approach
3. Remove duplicate `useShallow` + memo pattern

**TDD approach**:
1. Write test for current `BotPlayers` behavior
2. Write test for current `RemotePlayers` behavior
3. Refactor to shared pattern
4. Verify tests pass

### Priority 2: Remove Diagnostic Code from Production

**Goal**: Clean up `TEMP BOT LOCATION DIAGNOSTIC` blocks

**Changes needed**:
1. Move diagnostic code to separate debug utility
2. Gate with `process.env.NODE_ENV !== 'production'` or similar
3. Remove from main component files

**TDD approach**:
1. Write test ensuring diagnostics don't break production
2. Refactor diagnostic code out
3. Verify tests pass

### Priority 3: Verify No Orphaned Code

**Goal**: Ensure all code is actually used

**Changes needed**:
1. Run `npm run build` to check for unused exports
2. Verify all imports are used
3. Remove unused constants/functions

**TDD approach**:
1. Write tests covering all exported functions
2. Refactor/remove unused code
3. Verify tests pass and build succeeds

### Priority 4: Improve Ground Y Consistency

**Goal**: Standardize ground Y correction across RemotePlayer and PlayerController

**Changes needed**:
1. Ensure `groundY` propagation is consistent
2. Verify `groundY + 0.75` approach in RemotePlayer matches player physics
3. Add tests for ground edge cases

**TDD approach**:
1. Write tests for ground Y edge cases
2. Refactor to ensure consistency
3. Verify tests pass

---

## Summary of Key Findings

| File | Function | Duplication | Legacy | Orphaned |
|------|----------|-------------|--------|----------|
| BotAI.jsx | Bot heuristic logic | None (unique) | None | None |
| BotPlayer.jsx | CPU opponent + physics | Pattern with RemotePlayer | Old ground probe comments | Verify `MAX_STEP` usage |
| BotPlayers.jsx | Bot rendering manager | Duplicate of RemotePlayers | None | None |
| botRegistry.js | Bot shared state | None (unique) | None | None |
| BotRenderer.jsx | Bot pure renderer | Pattern with RemotePlayers | None | None |
| PlayerController.jsx | Local player physics + reconciliation | None (unique) | None | Verify all functions used |
| PlayerModel.jsx | Character model + animation | None (unique) | Old GLSL chunk issues | Verify all animations used |
| RemotePlayer.jsx | Remote player interpolation | Duplicate of BotPlayers pattern | TEMP diagnostic blocks | Verify all code paths |
| RemotePlayers.jsx | Remote players manager | Duplicate of BotPlayers | None | None |

**Overall duplication level**: MEDIUM - BotPlayers/RemotePlayers pattern repeated, but appropriate for different player types

**Refactoring priority**: HIGH - Standardize bot/remote player pattern and remove diagnostic code