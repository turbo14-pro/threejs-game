# Plan Audit: Bot AI Architecture Unification with gama3d

## Summary
The plan outlines a comprehensive unification of bot AI using gama3d, making the server the physics authority, PlayerController the shared character control, and gama3d the bot AI brain. 

## Current State vs Plan Requirements

### ✅ Already in Place
- Physics worker runs Rapier at 30Hz in Web Worker (`server/ws-server.js`)
- Current bot heuristic AI in `ws-server.js` lines 461-602
- `BotAI.jsx` with `computeBotInput()` and `BotBrain` class
- `botRegistry.js` module-level shared state for bot targeting
- Arena geometry with deterministic seed 42 for cereal boxes
- Bot spawn positions (`ARENA_SPAWNS`, `botSpawnPosition()`)
- Table edge avoidance and respawn logic (`TABLE_RESPAWN_BOUNDS`, `randomTableRespawn()`)
- `resolveImpact()` function in BotAI.jsx (Newtonian collision resolution used by both bots and humans)
- `BOT_TUNING`, `BOT_COMBAT`, `TAG_COOLDOWN`, `FLEE_HEALTH` constants
- `createBotPersonality()`, `selectTarget()`, `computeAdaptiveDifficulty()` functions

### ❌ Missing / Not Started

| Category | Items | Status |
|----------|-------|--------|
| **Package Installation** | gama3d package | NOT INSTALLED - not in package.json |
| **Shared characterControl Module** | 12 pure functions extracted from PlayerController | NOT EXISTING |
| **NavMesh Generation** | server/navMesh.js with arena geometry | NOT CREATED |
| **Server gama3d BotBrain** | server/gama3dBotBrain.js with StateMachine | NOT CREATED |
| **Client BotRenderer** | BotRenderer.jsx interpolating snapshots | NOT CREATED |
| **BotPlayers Update** | Change from BotPlayer to BotRenderer | NOT UPDATED |
| **Game Store** | botSnapshots Map in useGameStore | NOT ADDED |
| **TD Tests** | characterControl, gama3dBotBrain, BotRenderer tests | NOT WRITTEN |

### **Critical Path Dependencies**
1. Install `gama3d` → Extract `characterControl.js` → Create NavMesh → Create BotBrain → Integrate into ws-server.js
2. Create BotRenderer → Update BotPlayers → Update game store → Remove old code

### **TDD Status**
All targeted test files are missing:
- `tests/shared/characterControl.test.js`
- `tests/server/gama3dBotBrain.test.js`  
- `tests/components/BotRenderer.test.jsx`

The plan uses TDD (Test-Driven Development) - write failing tests first, then implement. Currently at "write failing tests" phase for all three test suites.