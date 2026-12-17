# Plan 1: usePlayerMovement Hook

**Goal:** Extract input aggregation + velocity computation into `src/shared/usePlayerMovement.js`

**Approach:** Create pure hook taking input objects, returning velocity + input flags. Fix movement conventions seam by creating `movementConventions.js` adapter. TDD with Vitest.

**Branch:** `feat/movement-hooks-1-usePlayerMovement` (from `main`)

## Scope
- In: `usePlayerMovement` hook, `movementConventions.js` adapter, unit tests, PC.jsx integration
- Out: Other hooks, camera, networking, audio, collision

## Action Items

### Batch 1: Setup & Adapter
## Batch 1 Context
- Goal: Create movementConventions adapter + update characterControl
- This Batch: Adapter + CC integration
- Prev: None (first plan)
- Key: findings.md#movement-conventions-problem

- [ ] **Sync:** Mark completed tasks in plan.md, read findings.md
- [ ] Task 1.1: Create `src/shared/movementConventions.js` with single rotation→direction mapping
  ```js
  export const MOVEMENT_CONVENTION = {
    worldDirToCamRot: (dx, dz) => Math.atan2(-dx, -dz),
    camRotToWorldForward: (rot) => ({ x: -Math.sin(rot), z: -Math.cos(rot) }),
    camRotToWorldRight: (rot) => ({ x: Math.cos(rot), z: -Math.sin(rot) }),
  };
  ```
  Code: `src/shared/movementConventions.js`
- [ ] Task 1.2: Update `characterControl.computeVelocity` to use `MOVEMENT_CONVENTION.camRotToWorldForward`
  Code: `src/shared/characterControl.js`
- [ ] Task 1.3: **Commit:** `feat: add movementConventions adapter`

### Batch 2: Hook Skeleton + Failing Test (TDD)
## Batch 2 Context
- Goal: TDD skeleton for usePlayerMovement hook
- This Batch: Failing test + minimal hook
- Prev: Adapter created, CC updated
- Key: findings.md#hook-extraction-targets

- [ ] **Sync:** Mark completed tasks in plan.md, read findings.md
- [ ] Task 2.1: Create test file `src/shared/usePlayerMovement.test.js` with failing test
  ```js
  import { usePlayerMovement } from './usePlayerMovement';
  test('returns zero velocity when no input', () => {
    const result = usePlayerMovement({ keys: {}, mobileInput: {x:0,y:0}, gamepad: null, rotationY: 0, walkingInput: false, isDashing: false, menuOpen: false });
    expect(result.moveX).toBe(0);
    expect(result.moveZ).toBe(0);
  });
  ```
  Code: `src/shared/usePlayerMovement.test.js`
- [ ] Task 2.2: Run test to verify it fails
  Run: `npm run test -- src/shared/usePlayerMovement.test.js`
  Expected: FAIL (module not found)
- [ ] Task 2.3: Create minimal hook skeleton
  Code: `src/shared/usePlayerMovement.js`
- [ ] Task 2.4: Run test to verify it passes
  Run: `npm run test -- src/shared/usePlayerMovement.test.js`
  Expected: PASS
- [ ] **Commit:** `test: add failing test for usePlayerMovement`

### Batch 3: Implement Hook Logic (TDD)
## Batch 3 Context
- Goal: Implement input→velocity logic for all input types
- This Batch: Keyboard, gamepad, mobile, dash/menu gating
- Prev: Skeleton + failing test passing
- Key: findings.md#hook-extraction-targets

- [ ] **Sync:** Mark completed tasks in plan.md, read findings.md
- [ ] Task 3.1: Add test for keyboard input → velocity
  Code: `src/shared/usePlayerMovement.test.js`
- [ ] Task 3.2: Run test (fail)
- [ ] Task 3.3: Implement `finiteNum` sanitization + `computeVelocity` integration
  Code: `src/shared/usePlayerMovement.js`
- [ ] Task 3.4: Run test (pass)
- [ ] Task 3.5: Add test for gamepad input
  Code: `src/shared/usePlayerMovement.test.js`
- [ ] Task 3.6: Run test (fail) → implement → run (pass)
- [ ] Task 3.7: Add test for mobile input
  Code: `src/shared/usePlayerMovement.test.js`
- [ ] Task 3.8: Run test (fail) → implement → run (pass)
- [ ] Task 3.9: Add test for dash/menu gating (zero velocity)
  Code: `src/shared/usePlayerMovement.test.js`
- [ ] Task 3.10: Run test (fail) → implement → run (pass)
- [ ] **Commit:** `feat: implement usePlayerMovement hook`

### Batch 4: Integration with PlayerController
## Batch 4 Context
- Goal: Replace PC.jsx input aggregation with hook call
- This Batch: Import hook, replace lines ~850-950, verify walkingInput
- Prev: Hook implemented + tested
- Key: findings.md#migration-constraints

- [ ] **Sync:** Mark completed tasks in plan.md, read findings.md
- [ ] Task 4.1: Import `usePlayerMovement` in PC.jsx
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.2: Replace lines ~850-950 (input aggregation + computeVelocity) with hook call
  ```js
  const { moveX, moveZ, walkingInput, jumpingInput, slidingInput, dashInput } = usePlayerMovement({
    keys: getKeys(),
    mobileInput,
    gamepad: gp,
    rotationY: rotationY.current,
    walkingInput: false, // determined after speed
    isDashing: isDashing.current,
    menuOpen,
  });
  ```
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.3: Verify `walkingInput` logic moved correctly (determined before speed)
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.4: Run dev server, test movement in browser
  Run: `npm run dev` (manual verification)
- [ ] **Commit:** `feat: integrate usePlayerMovement into PlayerController`

### Batch 5: Test & Polish
## Batch 5 Context
- Goal: Full test suite + lint + build verification
- This Batch: All tests, lint, format, build
- Prev: Hook integrated in PC.jsx
- Key: findings.md#test-infrastructure

- [ ] **Sync:** Mark completed tasks in plan.md, read findings.md
- [ ] Task 5.1: Run all tests
  Run: `npm run test`
  Expected: All pass
- [ ] Task 5.2: Lint + format
  Run: `npm run lint`
- [ ] Task 5.3: Build
  Run: `npm run build`
- [ ] **Commit:** `chore: lint, format, build verify`

### Batch 6: Push
## Batch 6 Context
- Goal: Push feature branch to remote
- This Batch: Git push
- Prev: All validation passing
- Key: N/A

- [ ] **Sync:** Mark completed tasks in plan.md
- [ ] Task 6.1: Push branch
  Run: `git push origin feat/movement-hooks-1-usePlayerMovement`

## Validation
- [ ] All tests pass (including new hook tests)
- [ ] Coverage ≥ 70% for new hook
- [ ] No lint/type errors
- [ ] Build succeeds
- [ ] Manual movement works in browser (WASD, gamepad, mobile)

## Open Questions
- [ ] Test file location: co-located (`usePlayerMovement.test.js`) vs `tests/`?
- [ ] Should hook receive `getWalkSpeed`/`getSprintSpeed` as params or import from CFG?
- [ ] `walkingInput` determination: hook returns it or caller computes?

## Phase Context (for next plan)
- Previous: None (first plan)
- Key Findings: movementConventions adapter created, CC updated, hook tested and integrated
- Current State: usePlayerMovement extracted, PC.jsx uses hook for input→velocity
- Next: useJumpController extraction (depends on jumpStateMachine, soundManager)