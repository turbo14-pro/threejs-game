# Decisions

- Architectural commitments made in this project.

- [shared-character-control-plan] Extracted shared character control logic into src/shared/characterControl.js for local, remote, and bot characters.

- [hook-integration-execute-plan] Updated plan-04 Execute.agent.md with Hook Integration section, hook catalogue, and revised step references to use vscode copilot hooks for task management, context handling, and verification.

- [glass-surface-tilt-props-removed] GlassSurface tilt props: Removed redundant maxTiltAngle prop. Component now uses only maxTiltAngleX (forward/backward) and maxTiltAngleY (side/side) with defaults 20 and 5 respectively.

- [glass-surface-floating-motion] GlassSurface floating/rocking motion: Added floatAmplitudeX, floatAmplitudeY, floatSpeed props. When not hovering, card oscillates around -12° (rotateY) and 2° (rotateX) with gentle sine wave animation. Hovering applies constrained tilt limits.

- [directional-light-behavior-audit] Directional light behavior audit: Light follows player with 50m offset, clamped to 50m radius sphere. Shadow quality controls resolution and bias. Key remount on quality change. Shadow camera updated each frame.

- [light-follower-debug-log] Added debugLog('lights') to LightFollower.jsx to track light position updates each frame. Two debug messages added: on component load and during useFrame position update.

- [light-follower-debug-log-fix] Fixed debugLog pos access order in LightFollower.jsx - moved debug logs after pos variable initialization to fix ReferenceError: Cannot access 'pos' before initialization

- [light-follower-debug-log-reduce-spam] Updated debugLog in LightFollower.jsx to only log when player position is non-zero, preventing spam of 0:0:0 vectors at game start

- [light-follower-diagnostic-logging] Added extensive debug logging to LightFollower.jsx to diagnose why player position is not being read from store - logging raw storePos values, finiteness checks, and fallback to playerBodyRef translation

- [light-follower-pos-initialization-fix] Fixed LightFollower.jsx - ensured pos variable is initialized before any debug logging or store/body ref reads. The variable `let pos = new THREE.Vector3(0, 0, 0);` is now declared first, before reading from Zustand store or falling back to playerBodyRef.translation().

- [light-follower-movement-debug-log] Added movement-detection debug logging to LightFollower.jsx - only logs when light position changes (pos.distanceTo(prevPos) > 0.01), preventing spam when position is static

- [player-position-flow-assessment] Assessed player position flow: PlayerController calls useGameStore.getState().setPlayerPosition(translation) every frame after obtaining translation from Rapier physics. LightFollower reads from useGameStore.getState().player.position each frame. The debug logs added will reveal if store is being updated or if there's a timing/initialization issue. Recommend keeping LightFollower retrieving from store (existing pattern) but enhancing debug output to diagnose any issues.

- [player-position-retrieval-options] User requests 5 ways to retrieve player position for LightFollower. Current store-based approach not working - debug shows Null/Undefined. Need to present 5 alternative approaches with analysis.

- [advanced-player-position-analysis] User wants advanced analysis - cease current debug strategies, analyze codebase communication patterns for player position, eliminate non-working options, provide real alternatives with code examples
