# Plan 4: useSlideController Hook

**Goal:** Extract slide mechanics into `src/shared/useSlideController.js`

**Approach:** Create hook owning slide state (activation, velocity-based duration, cooldown scaling, sound fade). Assumes Plans 1-3 done and tested.

**Branch:** `feat/movement-hooks-4-useSlideController` (from `main`)

## Scope
- In: `useSlideController` hook, unit tests, PC.jsx integration (replaces lines ~1030-1150)
- Out: Other hooks, camera, networking, audio, collision

## Prerequisites (from Plans 1-3)
- `usePlayerMovement` extracted (provides `slidingInput`, `moving`, `walkingInput`)
- `useJumpController` extracted
- `useDashController` extracted
- `movementConventions.js` exists
- `playerConfig.getSlideSpeed`, `getPowerUpEffect` available
- `soundManager`, `audioFlag` available

## Action Items

### Batch 1: Hook Skeleton + Failing Test (TDD)
- [ ] Task 1.1: Create test file `src/shared/useSlideController.test.js` with failing test
  ```js
  import { useSlideController } from './useSlideController';
  test('returns isSliding=false when no slide input', () => {
    const result = useSlideController({
      slidingInput: false,
      isSliding: false,
      currentlyGrounded: true,
      moving: false,
      walkingInput: false,
      slideCooldown: 0,
      rigidBodyRef: { current: { linvel: () => ({x:0,y:0,z:0}), setLinvel: () => {} } },
      playerGroupRef: { current: null },
      delta: 1/60,
      powerUp: null,
      audioFlag: () => true,
    });
    expect(result.isSliding).toBe(false);
    expect(result.activateSlide).toBeDefined();
  });
  ```
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 1.2: Run test to verify it fails
  Run: `npm run test -- src/shared/useSlideController.test.js`
  Expected: FAIL (module not found)
- [ ] Task 1.3: Create minimal hook skeleton with all refs
  Code: `src/shared/useSlideController.js`
- [ ] Task 1.4: Run test to verify it passes
  Run: `npm run test -- src/shared/useSlideController.test.js`
  Expected: PASS
- [ ] **Commit:** `test: add failing test for useSlideController`

### Batch 2: Implement Activation Logic (TDD)
- [ ] Task 2.1: Add test for slide activation (grounded + moving + not walking + cooldown ready)
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 2.2: Run test (fail) → implement activation conditions → run (pass)
- [ ] Task 2.3: Add test for velocity-based duration scaling (0.1s at low speed, 0.6s at full)
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 2.4: Run test (fail) → implement `slideHSpeed / 10` clamped → run (pass)
- [ ] Task 2.4: Add test for slide burst (direction * 1.5)
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 2.5: Run test (fail) → implement → run (pass)
- [ ] Task 2.6: Add test for upward momentum cancel (setLinvel y = min(y, 0))
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 2.7: Run test (fail) → implement → run (pass)
- [ ] Task 2.8: Add test for force down impulse (y = -5)
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 2.9: Run test (fail) → implement → run (pass)
- [ ] Task 2.10: Add test for slide sound play (audioFlag gated)
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 2.11: Run test (fail) → implement soundManager.playPositional → run (pass)
- [ ] Task 2.12: Add test for sound release on re-activation (stopLoopSound)
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 2.13: Run test (fail) → implement → run (pass)
- [ ] **Commit:** `feat: implement slide activation logic`

### Batch 3: Implement Slide Timer + Cooldown Scaling (TDD)
- [ ] Task 3.1: Add test for slide timer decay per frame
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 3.2: Run test (fail) → implement → run (pass)
- [ ] Task 3.2: Add test for slide end when timer expires
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 3.3: Run test (fail) → implement → run (pass)
- [ ] Task 3.4: Add test for slide end when not grounded
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 3.5: Run test (fail) → implement → run (pass)
- [ ] Task 3.6: Add test for cooldown scaling (max(0.3, intendedDuration / 2))
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 3.7: Run test (fail) → implement → run (pass)
- [ ] Task 3.8: Add test for slide sound fade-out (rapid fade 6*delta)
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 3.9: Run test (fail) → implement slideFadeRef logic → run (pass)
- [ ] Task 3.10: Add test for sound release when volume <= 0.01
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 3.11: Run test (fail) → implement stopLoopSound → run (pass)
- [ ] Task 3.12: Add test for audioFlag gating (sound off = immediate release)
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 3.13: Run test (fail) → implement → run (pass)
- [ ] Task 3.14: Add test for slide cooldown decay per frame
  Code: `src/shared/useSlideController.test.js`
- [ ] Task 3.15: Run test (fail) → implement → run (pass)
- [ ] **Commit:** `feat: implement slide timer and cooldown scaling`

### Batch 4: Integration with PlayerController
- [ ] Task 4.1: Import `useSlideController` in PC.jsx
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.2: Replace lines ~1030-1150 (slide activation, duration, cooldown, sound fade) with hook call
  ```js
  const slideResult = useSlideController({
    slidingInput,
    isSliding,
    currentlyGrounded,
    moving,
    walkingInput,
    slideCooldown: slideCooldown.current,
    rigidBodyRef,
    playerGroupRef,
    delta,
    powerUp: useGameStore.getState().powerUp,
    audioFlag,
    soundManager,
    stopLoopSound, // from PC.jsx
  });
  
  // Update refs/state from hook
  isSliding = slideResult.isSliding;
  slideTimer.current = slideResult.slideTimer;
  slideCooldown.current = slideResult.slideCooldown;
  intendedSlideDuration.current = slideResult.intendedSlideDuration;
  slideSoundRef.current = slideResult.slideSoundRef;
  slideFadeRef.current = slideResult.slideFadeRef;
  isSlidingRef.current = slideResult.isSliding; // for collision handler
  ```
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.3: Remove local slide refs/state from PC.jsx (`isSliding`, `slideTimer`, `slideSoundRef`, `slideFadeRef`, `slideCooldown`, `intendedSlideDuration`, `isSlidingRef`)
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.4: Update velocity application to use slide speed when sliding
  Code: `src/components/Player/PlayerController.jsx`
- [ ] Task 4.5: Run dev server, test sliding in browser (activation, duration scaling, cooldown, sound fade)
  Run: `npm run dev` (manual verification)
- [ ] **Commit:** `feat: integrate useSlideController into PlayerController`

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
  Run: `git push origin feat/movement-hooks-4-useSlideController`

## Validation
- [ ] All tests pass (including new hook tests)
- [ ] Coverage ≥ 70% for new hook
- [ ] No lint/type errors
- [ ] Build succeeds
- [ ] Manual sliding works in browser (activation, velocity-based duration, cooldown scaling, sound fade)

## Open Questions
- [ ] Should hook receive `stopLoopSound` as param or import from utils?
- [ ] `soundManager` and `audioFlag` passed as params or imported?
- [ ] Hook returns slide velocity for caller to apply, or applies directly to rigidBodyRef?

## Phase Context (final)
- Previous: usePlayerMovement + useJumpController + useDashController extracted (Plans 1-3)
- Key Findings: slide state machine encapsulated, velocity-based duration + cooldown scaling tested, PC.jsx slide logic simplified
- Current State: All 4 movement hooks extracted, PC.jsx reduced to ~150 lines orchestrator
- Next: Camera, networking, audio, collision hooks (separate effort)