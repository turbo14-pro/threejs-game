# Plan 2: useJumpController Hook

**Goal:** Extract jump state machine glue code into `src/shared/useJumpController.js`

**Approach:** Create hook owning `jumpState` ref, calling `stepJumpState`, returning actions for PC.jsx. Assumes Plan 1 (usePlayerMovement) done and tested.

**Branch:** `feat/movement-hooks-2-useJumpController` (from `main`)

## Scope
- In: `useJumpController` hook, unit tests, PC.jsx integration (replaces lines ~1150-1220)
- Out: Other hooks, camera, networking, audio, collision

## Prerequisites (from Plan 1)
- `usePlayerMovement` extracted and integrated
- `movementConventions.js` exists
- `jumpStateMachine.js` (SM) pure and tested
- `soundManager` available

## Action Items

### Batch 1: Hook Skeleton + Failing Test (TDD)
## Batch 1 Context
- Goal: TDD skeleton for useJumpController hook
- This Batch: Failing test + minimal hook with jumpState ref
- Prev: Plan 1 done (usePlayerMovement extracted)
- Key: findings.md#hook-extraction-targets

- [ ] **Sync:** Mark completed tasks in plan.md, read findings.md
- [ ] Task 1.1: Create test file `src/shared/useJumpController.test.js` with failing test
  ```js
  import { useJumpController } from './useJumpController';
  test('returns applyPhysicsJump=false when grounded no jump input', () => {
    const result = useJumpController({
      currentlyGrounded: true,
      veryCloseToGround: true,
      jumpingInput: false,
      walkingInput: false,
      moveDir: 'for',
      currentVelocity: { x: 0, y: 0, z: 0 },
      animConfig: { jump: { launchFrames: 10 } },
      powerUp: null,
      delta: 1/60,
    });
    expect(result.applyPhysicsJump).toBe(false);
    expect(result.jumpPhase).toBe('none');
  });
  ```
  Code: `src/shared/useJumpController.test.js`
- [ ] Task 1.2: Run test to verify it fails
  Run: `npm run test -- src/shared/useJumpController.test.js`
  Expected: FAIL (module not found)
- [ ] Task 1.3: Create minimal hook skeleton with `jumpState` ref
  Code: `src/shared/useJumpController.js`
- [ ] Task 1.4: Run test to verify it passes
  Run: `npm run test -- src/shared/useJumpController.test.js`
  Expected: PASS
- [ ] **Commit:** `test: add failing test for useJumpController`

### Batch 2: Implement Core Logic (TDD)
## Batch 2 Context
- Goal: Implement jump state machine integration (launch, air, double, land)
- This Batch: stepJumpState call + all phase transitions
- Prev: Skeleton + failing test passing
- Key: findings.md#hook-extraction-targets

- [ ] **Sync:** Mark completed tasks in plan.md, read findings.md
- [ ] Task 2.1: Add test for jump launch phase (grounded + jump input)
  Code: `src/shared/useJumpController.test.js`
- [ ] Task 2.2: Run test (fail) → implement `stepJumpState` call → run (pass)
- [ ] Task 2.3: Add test for air phase (not grounded)
  Code: `src/shared/useJumpController.test.js`
- [ ] Task 2.4: Run test (fail) → implement → run (pass)
- [ ] Task 2.5: Add test for double jump (air + jump input rising edge)
  Code: `src/shared/useJumpController.test.js`
- [ ] Task 2.6: Run test (fail) → implement → run (pass)
- [ ] Task 2.7: Add test for land phase (air → veryCloseToGround + falling)
  Code: `src/shared/useJumpController.test.js`
- [ ] Task 2.8: Run test (fail) → implement → run (pass)
- [ ] Task 2.9: Add test for sound triggers (launch, land, jump)
  Code: `src/shared/useJumpController.test.js`
- [ ] Task 2.10: Run test (fail) → implement soundManager calls → run (pass)
- [ ] Task 2.11: Add test for jumpTransitionIdIncrement
  Code: `src/shared/useJumpController.test.js`
- [ ] Task 2.12: Run test (fail) → implement → run (pass)
- [ ] **Commit:** `feat: implement useJumpController core logic`

### Batch 3: Power-Up Integration (TDD)
## Batch 3 Context
- Goal: Add jump power-up support (maxJumps, sprint vs walk config)
- This Batch: getMaxJumps + animConfig.run_jump vs jump
- Prev: Core logic implemented + tested
- Key: findings.md#hook-extraction-targets

- [ ] **Sync:** Mark completed tasks in plan.md, read findings.md
- [ ] Task 3.1: Add test for jump power-up (maxJumps > 2)
  Code: `src/shared/useJumpController.test.js`
- [ ] Task 3.2: Run test (fail) → implement `getMaxJumps` integration → run (pass)
- [ ] Task 3.3: Add test for sprint vs walk jump config (animConfig.run_jump vs jump)
  Code: `src/shared/useJumpController.test.js`
- [ ] Task 3.4: Run test (fail) → implement → run (pass)
- [ ] **Commit:** `feat: add power-up support to useJumpController`

### Batch 4: Integration with PlayerController
## Batch 4 Context
- Goal: Replace PC.jsx jump glue code with hook call
- This Batch: Import hook, replace lines ~1150-1220, update PlayerModel props
- Prev: Hook implemented + tested with power-ups
- Key: findings.md#migration-constraints

- [ ] **Sync:** Mark completed tasks in plan.md, read findings.md
- [ ] Task 4.1: Import `useJumpController` in PC.jsx
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.2: Replace lines ~1150-1220 (jumpInput prep + stepJumpState + UI sync) with hook call
  ```js
  const jumpResult = useJumpController({
    currentlyGrounded,
    veryCloseToGround,
    jumpingInput,
    walkingInput,
    moveDir,
    currentVelocity: rigidBodyRef.current.linvel(),
    animConfig,
    powerUp,
    delta,
  });
  
  // Apply physics jump if triggered
  if (jumpResult.applyPhysicsJump) {
    const safeCurVX = Number.isFinite(currentVelocity.x) ? currentVelocity.x : 0;
    const safeCurVZ = Number.isFinite(currentVelocity.z) ? currentVelocity.z : 0;
    rigidBodyRef.current.setLinvel({x: safeCurVX, y: jumpResult.physicsJumpVelocity, z: safeCurVZ}, true);
  }
  
  // Play sound if triggered
  if (jumpResult.soundTrigger && playerGroupRef.current) {
    soundManager.playPositional(jumpResult.soundTrigger, playerGroupRef.current, 1.0, 5, 1.0, 50, false);
  }
  
  // Update React state from hook
  if (jumpResult.jumpTransitionIdIncrement) {
    setJumpTransitionId((value) => value + 1);
  }
  if (jumpResult.jumpCount !== jumpCount) setJumpCount(jumpResult.jumpCount);
  if (jumpResult.jumpPhase !== jumpPhase) setJumpPhase(jumpResult.jumpPhase);
  ```
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.3: Remove local `jumpState` ref, `jumpPhase`, `jumpCount`, `jumpTransitionId` state from PC.jsx
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.4: Update PlayerModel props to use `jumpResult.jumpPhase` and `jumpResult.jumpLock.dir`
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.5: Run dev server, test jumping in browser (single, double, wall jump)
  Run: `npm run dev` (manual verification)
- [ ] **Commit:** `feat: integrate useJumpController into PlayerController`

### Batch 5: Test & Polish
- [ ] Task 5.1: Run all tests
  Run: `npm run test`
  Expected: All pass
- [ ] Task 5.2: Lint + format
  Run: `npm run lint`
- [ ] Task 5.3: Build
  Run: `npm run build`
- [ ] **Commit:** `chore: lint, format, build verify`

### Batch 6: Push
- [ ] Task 6.1: Push branch
  Run: `git push origin feat/movement-hooks-2-useJumpController`

## Validation
- [ ] All tests pass (including new hook tests)
- [ ] Coverage ≥ 70% for new hook
- [ ] No lint/type errors
- [ ] Build succeeds
- [ ] Manual jumping works in browser (single, double, wall jump, power-ups)

## Open Questions
- [ ] Should hook own `soundManager` calls or return `soundTrigger` for caller?
- [ ] `animConfig` passed as param or imported from store?
- [ ] Hook returns `jumpLock` for PlayerModel animation locking?

## Phase Context (for next plan)
- Previous: usePlayerMovement extracted (Plan 1)
- Key Findings: jumpState ref encapsulated, SM integration tested, PC.jsx uses hook
- Current State: useJumpController extracted, PC.jsx jump logic simplified
- Next: useDashController extraction (independent state machine)