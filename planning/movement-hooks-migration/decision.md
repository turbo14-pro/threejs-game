# Decision: Movement Hooks Migration (4 Hooks)

## Aliases
PC=PlayerController, SM=jumpStateMachine, CC=characterControl, CFG=playerConfig, SM=soundManager

## What & Why
Extract 4 movement hooks from PC.jsx into src/shared/ to deepen shallow module. Each hook: single responsibility, pure interface, testable, reusable for bots/replay.

## Who
AI agents + human devs maintaining 3D multiplayer game

## Constraints
- No JSX changes to PC.jsx
- Props unchanged (sendUpdate, rigidBodyRef)
- Sequential: each plan assumes previous hook done
- Must pass deletion test (concentrates complexity)
- Must fix movement conventions seam (3 divergent mappings)

## Non-Goals
- Camera, networking, audio, collision hooks (separate effort)
- Store architecture changes (domain stores)
- Physics abstraction layer

## Assumptions
- Vitest + React Testing Library available
- SM, CC, CFG already pure and tested
- soundManager global singleton safe to import
- Rapier refs (rigidBodyRef, world, rapier) passed as params

## Decision Log: decision → Rationale
1 Extract 4 hooks sequentially → isolates risk, each testable independently
2 Hooks in src/shared/ → matches existing shared logic (SM, CC, CFG)
3 Hook interface: input object → output object → pure, testable, no React deps in logic
4 Pass Rapier refs as params → avoids useRapier() in hook (testability)
5 Fix movementConventions in Plan 1 → single adapter for all 3 code paths
6 usePlayerMovement first → foundation for other hooks (velocity input)
7 useJumpController second → already uses SM (shared), just glue code
8 useDashController third → independent state machine, clear boundaries
9 useSlideController last → depends on velocity from usePlayerMovement
10 Each plan: TDD (test → implement → verify) → quality gate

## Decision Gap Log
1 Test file structure for hooks (co-located vs tests/) → open
2 Whether hooks use Zustand selectors internally or receive store values as params → open
3 soundManager import strategy (direct vs passed) → open
4 Migration order validation with user → open

## Approaches Considered
### Recommended: Sequential 4-plan pipeline
Each plan standalone, assumes previous done. Grilling loop per hook for interface design.

### Alternative: Single big plan
Higher risk, harder to verify incrementally, violates small-context principle.

### Alternative: Parallel extraction
Race conditions on shared refs, harder to test integration.