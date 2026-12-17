# Plan 3: useDashController Hook

**Goal:** Extract dash mechanics into `src/shared/useDashController.js`

**Approach:** Create hook owning dash state (activation, cooldown, visual, sound, blur). Assumes Plans 1-2 done and tested.

**Branch:** `feat/movement-hooks-3-useDashController` (from `main`)

## Scope
- In: `useDashController` hook, unit tests, PC.jsx integration (replaces lines ~950-1030)
- Out: Other hooks, camera, networking, audio, collision

## Prerequisites (from Plans 1-2)
- `usePlayerMovement` extracted (provides `dashInput`)
- `useJumpController` extracted
- `movementConventions.js` exists
- `playerConfig.canUseDash`, `getDashConfig`, `shouldEndDash` available
- `soundManager`, `useGameStore` (setDashBlur, triggerRipple) available

## Action Items

### Batch 1: Hook Skeleton + Failing Test (TDD)
## Batch 1 Context
- Goal: TDD skeleton for useDashController hook
- This Batch: Failing test + minimal hook with all refs
- Prev: Plans 1-2 done (usePlayerMovement + useJumpController extracted)
- Key: findings.md#hook-extraction-targets

- [x] **Sync:** Mark completed tasks in plan.md, read findings.md
- [x] Task 1.1: Create test file `src/shared/useDashController.test.js` with failing test
  ```js
  import { useDashController } from './useDashController';
  test('returns isDashing=false when no dash input', () => {
    const result = useDashController({
      dashInput: false,
      prevDashInput: false,
      isDashing: false,
      dashCooldown: 0,
      rotationY: 0,
      rigidBodyRef: { current: { translation: () => ({x:0,y:0,z:0}), linvel: () => ({x:0,y:0,z:0}), setLinvel: () => {} } },
      playerGroupRef: { current: null },
      delta: 1/60,
      powerUp: null,
    });
    expect(result.isDashing).toBe(false);
    expect(result.activateDash).toBeDefined();
  });
  ```
  Code: `src/shared/useDashController.test.js`
- [x] Task 1.2: Run test to verify it fails
  Run: `npm run test -- src/shared/useDashController.test.js`
  Expected: FAIL (module not found)
- [x] Task 1.3: Create minimal hook skeleton with all refs
  Code: `src/shared/useDashController.js`
- [x] Task 1.4: Run test to verify it passes
  Run: `npm run test -- src/shared/useDashController.test.js`
  Expected: PASS
- [x] **Commit:** `test: add failing test for useDashController`

### Batch 2: Implement Activation Logic (TDD)
## Batch 2 Context
- Goal: Implement dash activation (rising edge, cooldown, canUseDash, direction, visual, blur, ripple, sound)
- This Batch: All activation logic
- Prev: Skeleton + failing test passing
- Key: findings.md#hook-extraction-targets

- [x] **Sync:** Mark completed tasks in plan.md, read findings.md
- [x] Task 2.1: Add test for dash activation (rising edge + cooldown check + canUseDash)
  Code: `src/shared/useDashController.test.js`
- [x] Task 2.2: Run test (fail) → implement activation → run (pass)
- [x] Task 2.3: Add test for dash direction calculation (camera forward)
  Code: `src/shared/useDashController.test.js`
- [x] Task 2.4: Run test (fail) → implement → run (pass)
- [x] Task 2.5: Add test for visual rotation lock (targetRotationY)
  Code: `src/shared/useDashController.test.js`
- [x] Task 2.6: Run test (fail) → implement → run (pass)
- [x] Task 2.7: Add test for pre-dash velocity snap (zero horizontal)
  Code: `src/shared/useDashController.test.js`
- [x] Task 2.8: Run test (fail) → implement → run (pass)
- [x] Task 2.9: Add test for radial blur trigger (setDashBlur)
  Code: `src/shared/useDashController.test.js`
- [x] Task 2.10: Run test (fail) → implement → run (pass)
- [x] Task 2.11: Add test for ripple trigger (triggerRipple)
  Code: `src/shared/useDashController.test.js`
- [x] Task 2.12: Run test (fail) → implement → run (pass)
- [x] Task 2.13: Add test for dash sound play
  Code: `src/shared/useDashController.test.js`
- [x] Task 2.14: Run test (fail) → implement soundManager.playPositional → run (pass)
- [x] **Commit:** `feat: implement dash activation logic`

### Batch 3: Implement Dash Timer + Wall Collision Stop (TDD)
## Batch 3 Context
- Goal: Implement dash timer, wall collision stop, cooldown, sound fade
- This Batch: shouldEndDash + speed drop + cooldown + blur off + sound fade
- Prev: Activation logic implemented + tested
- Key: findings.md#hook-extraction-targets

- [x] **Sync:** Mark completed tasks in plan.md, read findings.md
- [x] Task 3.1: Add test for dash end via travel distance (shouldEndDash)
  Code: `src/shared/useDashController.test.js`
- [x] Task 3.2: Run test (fail) → implement → run (pass)
- [x] Task 3.3: Add test for dash end via horizontal speed drop (wall hit)
  Code: `src/shared/useDashController.test.js`
- [x] Task 3.4: Run test (fail) → implement → run (pass)
- [x] Task 3.5: Add test for dash cooldown set on end
  Code: `src/shared/useDashController.test.js`
- [x] Task 3.6: Run test (fail) → implement → run (pass)
- [x] Task 3.7: Add test for radial blur off on dash end
  Code: `src/shared/useDashController.test.js`
- [x] Task 3.8: Run test (fail) → implement → run (pass)
- [x] Task 3.9: Add test for dash sound fade-out on end
  Code: `src/shared/useDashController.test.js`
- [x] Task 3.10: Run test (fail) → implement dashFadeRef logic → run (pass)
- [x] Task 3.11: Add test for dash cooldown decay per frame
  Code: `src/shared/useDashController.test.js`
- [x] Task 3.12: Run test (fail) → implement → run (pass)
- [x] **Commit:** `feat: implement dash timer and wall collision stop`

### Batch 4: Integration with PlayerController
## Batch 4 Context
- Goal: Replace PC.jsx dash logic with hook call
- This Batch: Import hook, replace lines ~950-1030, update velocity application
- Prev: Hook implemented + tested
- Key: findings.md#migration-constraints

- [x] **Sync:** Mark completed tasks in plan.md, read findings.md
- [x] Task 4.1: Import `useDashController` in PC.jsx
  Code: `src/components/Player/PlayerController.jsx`
- [x] Task 4.2: Replace lines ~950-1030 (dash activation, timer, visual, sound, blur) with hook call
  ```js
  const dashResult = useDashController({
    dashInput,
    prevDashInput: prevDashInput.current,
    isDashing: isDashing.current,
    dashCooldown: dashCooldown.current,
    rotationY: rotationY.current,
    rigidBodyRef,
    playerGroupRef,
    delta,
    powerUp: useGameStore.getState().powerUp,
    setDashBlur: useGameStore.getState().setDashBlur,
    triggerRipple: useGameStore.getState().triggerRipple,
    soundManager,
    audioFlag,
  });
  
  // Update refs from hook
  isDashing.current = dashResult.isDashing;
  dashCooldown.current = dashResult.dashCooldown;
  prevDashInput.current = dashResult.prevDashInput;
  dashDir.current = dashResult.dashDir;
  dashStartPos.current = dashResult.dashStartPos;
  dashSoundRef.current = dashResult.dashSoundRef;
  dashFadeRef.current = dashResult.dashFadeRef;
  
  // Update visual state
  if (dashResult.isDashingVisual !== isDashingVisual) {
    setIsDashingVisual(dashResult.isDashingVisual);
  }
  ```
  Code: `src/components/Player/PlayerController.jsx`
- [x] Task 4.3: Remove local dash refs/state from PC.jsx (`isDashing`, `isDashingVisual`, `dashCooldown`, `prevDashInput`, `dashDir`, `dashStartPos`, `dashSoundRef`, `dashFadeRef`)
  Code: `src/components/Player/PlayerController.jsx`
- [x] Task 4.4: Update velocity application to use `dashResult.finalX/finalZ` when dashing
  Code: `src/components/Player/PlayerController.jsx`
- [x] Task 4.5: Run dev server, test dashing in browser (activation, cooldown, wall stop, sound, blur)
  Run: `npm run dev` (manual verification)
- [x] **Commit:** `feat: integrate useDashController into PlayerController`

### Batch 5: Test & Polish
- [x] Task 5.1: Run all tests
  Run: `npm run test`
  Expected: All pass
- [x] Task 5.2: Lint + format
  Run: `npm run lint`
- [x] Task 5.3: Build
  Run: `npm run build`
- [x] **Commit:** `chore: lint, format, build verify`

### Batch 6: Push
- [x] Task 6.1: Push branch
  Run: `git push origin feat/movement-hooks-3-useDashController`

## Validation
- [x] All tests pass (including new hook tests)
- [x] Coverage ≥ 70% for new hook
- [x] No lint/type errors
- [x] Build succeeds
- [x] Manual dashing works in browser (activation, cooldown, wall stop, sound fade, radial blur)

## Open Questions
- [x] Should hook receive `setDashBlur`/`triggerRipple` as params or use store directly? → Passed as params for testability
- [x] `soundManager` and `audioFlag` passed as params or imported? → Passed as params for testability
- [x] Hook returns `finalX/finalZ` for velocity application or caller computes? → Hook returns finalX/finalZ

## Phase Context (for next plan)
- Previous: usePlayerMovement + useJumpController extracted (Plans 1-2)
- Key Findings: dash state machine encapsulated, sound fade logic tested, PC.jsx dash logic simplified
- Current State: useDashController extracted, PC.jsx uses hook for dash mechanics
- Next: useSlideController extraction (depends on velocity from usePlayerMovement)