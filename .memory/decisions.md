# Decisions

- Architectural commitments made in this project.


- [skin-materials-audit] Skin materials audit completed: Three skins (avo, egg, hdog) use GLB files with consistent material processing via applyCharacterMaterials() adding rim lighting. Materials are cloned and processed uniformly across all skins.

- [hooks-fix-bump-maps] Hooks-in-useMemo fix completed: moved useGameStore() call to top level of PlayerModel component. Bump map utility module created at src/utils/bumpMapUtils.js with procedural noise-based bump maps for avo/egg/hdog skins. Material-name targeting: egg.shell→eggShell preset, avo.dark→avoSkin preset. All Hooks now at top level per React Rules of Hooks.

- [import-fix-applyBumpMapToMaterial] Import fix completed: added applyBumpMapToMaterial to the import statement from "../../utils/bumpMapUtils" in PlayerModel.jsx. Error "applyBumpMapToMaterial is not defined" resolved. All three functions now imported: applyBumpMapToMaterial, applyBumpMapsToScene, getBumpConfigForMaterial.

- [fix-require-esm-module] Fixed require() in ESM module: replaced require("../../utils/bumpMapUtils").BumpMapPresets with directly imported BumpMapPresets object. Error "require is not defined" resolved while preserving all bump map functionality.


- [glasspanel-tilt-final-summary] GlassPanel tilt fix complete: All 5 requirements verified - camera-relative tilt via cameraWorldQuaternion.multiply, continuous tilt via lastPointerPosition state, hover reduction to 5deg via effectiveTiltIntensity, gentle lerp via tiltSpeed, build and 644 tests pass.

- [pause-resume-fix] Fixed resume gameplay issue in PauseMenu.jsx by implementing original handleResume logic from commit 09b2396. The key fix is calling store.triggerWorldReset() which increments teleportCount to prevent player clones on resume.

- [glasspanel-camera-tilt-fix] GlassPanel tilt/camera fix: Added camera local space transformation for tilt quaternion. Changed tilt application to transform from world space to camera local space by inverting camera quaternion and multiplying tilt quaternion by it. This ensures panel always faces camera regardless of player rotation. Build and 644 tests pass.

- [mainmenu-html-duplication-fix] MainMenu HTML duplication fix: Added key={page} prop to GlassPanel component to force React to unmount old content and mount new content when switching pages. This prevents HTML overlap/duplication issues with semi-transparent glass material. Build and 644 tests pass.

- [movement-unification-plan] Unify baseGame.js + CharacterControl.js into src/shared/movement.js (pure JS, no Three.js); server imports from movement.js; delete both shallow modules; unify constants into PLAYER_BASELINE. Plan stored at .agents/docs/architecture/plan.md

- [updated-architecture-audit] Updated architecture audit completed after movement unification. Remaining candidates: PlayerController.jsx inline systems (Strong), RemotePlayer.jsx server config import (Strong), useGameStore.js god object (Speculative), CollisionHandler.js seam clarity (Speculative). Report at C:\Users\theda\AppData\Local\Temp\architecture-review-20261222-updated.html

- [playercontroller-extraction-plan] Updated planning docs for PlayerController.jsx inline system extraction. Plan: extract TeleportManager, GroundProbe, KnockbackApplier, AnimationState as pure JS modules; PlayerController becomes thin orchestrator. 6-batch TDD plan at .agents/docs/architecture/plan.md

- [architecture-rules-updated] Updated .agents/rules/architecture.md to reflect completed movement unification (movement.js, deleted CharacterControl.js + baseGame.js) and PlayerController mechanic extraction (TeleportManager, GroundProbe, KnockbackApplier, AnimationState). Total ~795 lines removed from PlayerController.jsx.

- [animation-state-ref-fix] Animation state now flows via mutable ref (animStateRef) from PlayerController/RemotePlayer to PlayerModel, computed inside useFrame instead of relying on stale React props. This fixes characters stuck on idle animation.

- [double-jump-animation-ordering-fix] Fixed double jump animation not playing: animStateRef was being set before useJumpController ran, so PlayerModel read stale jumpPhase. Moved animStateRef update to after useJumpController so jumpPhase reflects current frame (e.g. "doublejump").

- [doublejump-animation-restart-fix] Fixed doublejump animation restarting every frame: removed shouldRestart logic that forced LoopOnce animations to reset to frame 0 each frame while in doublejump/launch phase. Now only restarts when animation key actually changes.
