import React, {useRef, useState, useEffect, useCallback} from "react";
import {useFrame, useThree} from "@react-three/fiber";
import {useKeyboardControls} from "@react-three/drei";
import {RigidBody, CapsuleCollider, useRapier} from "@react-three/rapier";
import * as THREE from "three";
import PlayerModel, {ContactShadow} from "./PlayerModel.jsx";
import {useGameStore} from "../../store/useGameStore";
import {useShallow} from "zustand/react/shallow";
import {PLAYER_BASELINE, getMaxJumps, getPowerUpEffect, getActionIntensity} from "../../config/playerConfig";
import {setLocalPlayerWorldPos, setLocalPlayerWorldVel} from "../World/items/PowerUpCoin.jsx";
import {damageBot, applyBotKnockback, getBotVelocity} from "./botRegistry.js";
import {BOT_COMBAT} from "./BotAI.jsx";
import {
    computeVelocity,
    applyJump,
    applyDash,
    applySlide,
    getGroundedState,
    getGroundY,
    resolveImpact,
    getWalkSpeed,
    getSprintSpeed,
    getDashSpeed,
    getSlideSpeed,
} from "../../shared/characterControl.js";
import {useDashController} from "../../shared/useDashController.js";
import {useJumpController} from "../../shared/useJumpController.js";
import {useSlideController} from "../../shared/useSlideController.js";
import {createInitialJumpState} from "../../shared/jumpStateMachine.js";
import {createInitialCameraState, updateCameraInput, stepCamera} from "../../shared/CameraController.js";
import {createInitialNetworkState, stepNetwork, handleReconciliation} from "../../shared/NetworkBroadcaster.js";
import {handleCollision as handleCollisionShared} from "../../shared/CollisionHandler.js";
import {soundManager, computeHitVolume} from "../../utils/SoundManager";
import {audioFlag} from "../../utils/audioDebugFlags";
import {useGamepad} from "../../hooks/useGamepad.js";
// The debug helpers are also published on globalThis by utils/debugLog.js, but
// relying on that global makes the module fail to load (ReferenceError) if the
// logger is ever tree-shaken or the import order changes. Import them directly.
import {debugLog, debugWarn, debugError} from "../../utils/debugLog";

const direction = new THREE.Vector3();
const frontVector = new THREE.Vector3();
const sideVector = new THREE.Vector3();
const rayDirection = new THREE.Vector3();
const camPos = new THREE.Vector3();
// P1-#12: shared scratch objects for the per-frame hot path. These used to be
// allocated with `new THREE.Vector3()` / `new THREE.Quaternion()` inside
// useFrame, which churns the GC every frame (60+/s) and can hitch the game.
const upAxis = new THREE.Vector3(0, 1, 0);
const rightAxis = new THREE.Vector3(1, 0, 0);
const scratchMeshForward = new THREE.Vector3();
const scratchCamForward = new THREE.Vector3();
const scratchQuat = new THREE.Quaternion();
const scratchCamOffset = new THREE.Vector3();
const scratchTarget = new THREE.Vector3();
const scratchLookDir = new THREE.Vector3();
const scratchLookTarget = new THREE.Vector3();

// P0-#3: states where the physics simulation must not advance. MENU keeps the
// old "attract mode" fall-through; PAUSED now freezes movement/physics/net.
const SIM_RUNNING_STATES = new Set(["PLAYING", "BATTLE", "DROP", "PREMATCH", "LOBBY"]);

// --- FOOTSTEP PLAYBACK RATE ---
// Maps horizontal velocity to a playback rate for movement loops.
// rate = hSpeed / referenceSpeed, so normal speed = 1.0 and a speed power-up
// that doubles velocity makes footsteps play 2x faster (higher pitch).
// Clamped to [0.5, 2.0] to avoid unnatural pitch shifts.
function footstepRate(hSpeed, referenceSpeed) {
    const r = referenceSpeed > 0 ? hSpeed / referenceSpeed : 1.0;
    return Math.max(0.5, Math.min(2.0, r));
}

// P1-#9: teleport targets must be finite + inside the world.
const TELEPORT_BOUNDS = {x: 290, yMin: -50, yMax: 400, z: 290};
function sanitizeTeleportTarget(t) {
    if (!t) return null;
    const x = Number(t.x),
        y = Number(t.y),
        z = Number(t.z);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
    return {
        x: Math.max(-TELEPORT_BOUNDS.x, Math.min(TELEPORT_BOUNDS.x, x)),
        y: Math.max(TELEPORT_BOUNDS.yMin, Math.min(TELEPORT_BOUNDS.yMax, y)),
        z: Math.max(-TELEPORT_BOUNDS.z, Math.min(TELEPORT_BOUNDS.z, z)),
    };
}

// P1-#11: sanitize a live Rapier translation proxy into plain numbers.
function snapTranslation(t) {
    try {
        if (!t) return null;
        const x = Number(t.x),
            y = Number(t.y),
            z = Number(t.z);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
        return {x, y, z};
    } catch {
        return null;
    }
}

export default function PlayerController({sendUpdate, rigidBodyRef: sharedBodyRef}) {
    // Use the shared ref from GameCanvas (so LightFollower can read the body)
    // when provided; otherwise fall back to a local ref.
    const localBodyRef = useRef();
    const rigidBodyRef = sharedBodyRef || localBodyRef;
    const playerGroupRef = useRef();
    const {camera, gl} = useThree();
    const {world, rapier} = useRapier();
    const [, getKeys] = useKeyboardControls();
    const gameState = useGameStore((state) => state.game.state);
    const mobileInput = useGameStore(useShallow((state) => state.mobileInput));
    const {poll} = useGamepad();
    const matchPhase = useGameStore((state) => state.game.phase);
    const countdown = useGameStore((state) => state.game.countdown);
    const playerHealth = useGameStore((state) => state.player.health);
    const healPlayer = useGameStore((state) => state.healPlayer);
    const selectedSkin = useGameStore((state) => state.player.selectedSkin);
    const triggerRipple = useGameStore((state) => state.triggerRipple);
    const addShockwave = useGameStore((state) => state.addShockwave);
    const triggerSlideImpact = useGameStore((state) => state.triggerSlideImpact);
    const knockbackCount = useGameStore((state) => state.knockbackCount);
    const knockbackDir = useGameStore(useShallow((state) => state.knockbackDir));
    const knockbackForce = useGameStore((state) => state.knockbackForce);
    const powerUp = useGameStore(useShallow((state) => state.powerUp));

    // --- PLAYER STATE ---
    // Note: isSliding, isMoving, isWalking, moveDir, jumpPhase, jumpTransitionId,
    // jumpCount, isDashingVisual are now managed by shared hooks (useSlideController,
    // useJumpController, useDashController). This file's useState declarations have been
    // removed to eliminate duplicate state management.
    const animConfig = useGameStore(useShallow((state) => state.player.playerAnimations));
    const setPlayerAnimations = useGameStore((state) => state.setPlayerAnimations);
    const targetRotationY = useRef(Math.PI);
    const rotationY = useRef(0);
    const isDashing = useRef(false);
    const prevDashInput = useRef(false);
    const dashCooldown = useRef(0);
    const physicsAccumulator = useRef(0);
    const netTick = useRef(0);
    // Network state — owned by NetworkBroadcaster (pure function)
    const netState = useRef(createInitialNetworkState());

    // --- JUMP STATE MACHINE (shared) ---
    const jumpState = useRef(createInitialJumpState());
    // Store jumpResult in ref for access in JSX (computed in useFrame)
    const jumpResultRef = useRef({
        jumpLock: {sprint: false, dir: "for"},
        jumpPhase: "none",
        jumpCount: 0,
        jumpTransitionIdIncrement: false,
        applyPhysicsJump: false,
        physicsJumpVelocity: 0,
        soundTrigger: null,
    });

    // --- RECONCILIATION LISTENER — Delegated to NetworkBroadcaster ---
    useEffect(() => {
        const unsubscribe = useGameStore.subscribe(
            (state) => state.lastServerState,
            (serverState) => {
                const result = handleReconciliation(netState.current, serverState, rigidBodyRef);

                if (result.shouldSnap) {
                    // Increment desync counter for LatencyGraph
                    useGameStore.getState().incrementDesyncCount();
                    debugLog("multiplayer", `Desync detected at tick ${serverState.tick}. Snapping...`);

                    // Apply authoritative snap
                    if (result.correctedPos && rigidBodyRef.current) {
                        rigidBodyRef.current.setTranslation(result.correctedPos, true);
                    }
                    if (result.correctedVel && rigidBodyRef.current) {
                        rigidBodyRef.current.setLinvel(result.correctedVel, true);
                    }

                    // Re-apply unacknowledged inputs (client-side prediction)
                    if (result.unacknowledgedInputs) {
                        result.unacknowledgedInputs.forEach((entry) => {
                            const {input, camRot} = entry;
                            const {w, a, s, d, walk} = input;

                            const moveInput = {
                                w: w ? 1 : 0,
                                a: a ? 1 : 0,
                                s: s ? 1 : 0,
                                d: d ? 1 : 0,
                                mobileInputX: 0,
                                mobileInputY: 0,
                                gpAxesLx: 0,
                                gpAxesLy: 0,
                            };
                            const speed = walk ? getWalkSpeed() : getSprintSpeed();
                            const {vx: moveX, vz: moveZ} = computeVelocity(moveInput, camRot, speed);

                            if (moveX !== 0 || moveZ !== 0) {
                                const currentVel = rigidBodyRef.current.linvel();
                                const safeMoveX = Number.isFinite(moveX) ? moveX : 0;
                                const safeMoveZ = Number.isFinite(moveZ) ? moveZ : 0;
                                const safeY = Number.isFinite(currentVel.y) ? currentVel.y : 0;
                                rigidBodyRef.current.setLinvel({x: safeMoveX, y: safeY, z: safeMoveZ}, true);
                            }
                        });
                    }
                }
            }
        );
        return unsubscribe;
    }, []);

    // --- REUSABLE HOOK RESULTS (initialized for initial render before useFrame runs) ---
    // useDashController is called inside useFrame, which doesn't execute on initial mount
    // before the first render. Initialize dashResult with default values here so the
    // JSX referencing dashResult.isDashingVisual doesn't throw ReferenceError.
    const dashResultDefault = {
        isDashing: false,
        isDashingVisual: false,
        dashCooldown: 0,
        prevDashInput: false,
        dashDir: {x: 0, y: 0, z: 0},
        dashStartPos: {x: 0, y: 0, z: 0},
        dashSoundRef: null,
        dashFadeRef: false,
        activateDash: false,
        targetRotationY: null,
        finalX: 0,
        finalZ: 0,
    };
    let dashResult = dashResultDefault;

    // --- JUMP PHASE INITIALIZATION ---
    // useJumpController is called inside useFrame, which doesn't execute on initial mount
    // before the first render. Initialize jumpPhase with default value here so the
    // JSX referencing jumpPhase doesn't throw ReferenceError.
    const jumpPhaseDefault = "none";
    let jumpPhase = jumpPhaseDefault;

    // --- PLAYER MODEL STATE INITIALIZATION ---
    // These variables are referenced in JSX for <PlayerModel> mounting but are only
    // updated inside useFrame. Initialize them here so the initial render doesn't
    // throw ReferenceError.
    const isMovingDefault = false;
    let isMoving = isMovingDefault;

    const moveDirDefault = "for";
    let moveDir = moveDirDefault;

    const isWalkingDefault = false;
    let isWalking = isWalkingDefault;

    const jumpTransitionIdDefault = 0;
    let jumpTransitionId = jumpTransitionIdDefault;

    const jumpCountDefault = 0;
    let jumpCount = jumpCountDefault;

    const isDashingVisualDefault = false;
    let isDashingVisual = isDashingVisualDefault;

    const isSlidingDefault = false;
    let isSliding = isSlidingDefault;

    // --- REFS / TIMERS ---
    // P1-#9: caps how many frames a teleport may keep re-applying (see useFrame).
    const teleportRetries = useRef(0);
    const lastDamageTime = useRef(0);

    const externalForce = useRef(new THREE.Vector3());
    const worldVelocityRef = useRef(new THREE.Vector3());
    const hSpeedRef = useRef(0); // Horizontal velocity, synced from useFrame for animation speed
    const currentlyGroundedRef = useRef(false); // Synced from useFrame for footstep callback
    const currentPhaseRef = useRef("none"); // Synced from useFrame for footstep callback
    const actualWalkingRef = useRef(false); // Synced from useFrame for footstep callback

    // P0-#4: unmount cleanup — stop loop sounds + detach them OUTSIDE the render
    // traversal (direct parent.remove() here is safe: we are in a React effect
    // cleanup, not inside three's updateMatrixWorld loop). Without this, a
    // remount (death/restart/StrictMode) leaves the old PositionalAudio nodes
    // attached to a dead parent chain — and every render then walks a corrupt
    // graph (the updateMatrixWorld crash) or linearRamps a NaN position.
    const stopLoopSound = useCallback((ref) => {
        const s = ref?.current;
        if (!s) return;
        ref.current = null;
        // Use the SoundManager release path: it stops playback, untracks the node
        // from `instances` and DEFERS the scene-graph detach (microtask) so we
        // never splice a parent's children array mid-traversal. Calling
        // parent.remove() inline from a useFrame collision handler is exactly what
        // caused "Cannot read properties of undefined (reading 'updateMatrixWorld')".
        try {
            soundManager?.release?.(s);
        } catch {
            /* fall through to manual cleanup */
        }
    }, []);
    useEffect(
        () => () => {
            stopLoopSound(dashSoundRef);
        },
        [stopLoopSound]
    );
    const preImpactVelocity = useRef(new THREE.Vector3());
    const isSlidingRef = useRef(false); // Mirror isSliding state for collision handler (avoids stale closure)
    const dashSoundRef = useRef(null); // Reference to fade dash sound
    const dashFadeRef = useRef(false); // True while dash sound is fading out
    const dashDir = useRef(new THREE.Vector3());
    const dashStartPos = useRef(new THREE.Vector3());

    // Slide state (managed by useSlideController hook)
    const slideState = useRef({
        isSliding: false,
        slideCooldown: 0,
        slideTimer: 0,
        intendedSlideDuration: 0.6,
        slideSoundRef: null,
        slideFadeRef: false,
    });

    // Baseline movement speeds (from PLAYER_BASELINE) — used by the footstep callback
    // which lives outside useFrame and needs stable references.
    const WALK_SPEED = PLAYER_BASELINE.movement.walkSpeed; // 4 m/s
    const SPRINT_SPEED = PLAYER_BASELINE.movement.sprintSpeed; // 35 m/s

    // 2-STEP ONE-SHOT FOOTSTEPS
    // Triggered by PlayerModel's animation loop event (once per 2-step cycle).
    // Two footsteps fire per loop (left + right) to match the 2-step animation.
    // Each footstep is a one-shot positional sound with velocity-based playback rate
    // so speed power-ups make footsteps play faster. Random detune on one-shots
    // provides variety without breaking velocity sync (detune is skipped on loops).
    // Uses refs synced from useFrame so the callback is stable and doesn't
    // recreate every frame.
    const playFootstep = useCallback(
        (_foot) => {
            if (!audioFlag("movementLoops")) return;
            if (!currentlyGroundedRef.current || currentPhaseRef.current !== "none") return;
            if (!playerGroupRef.current) return;

            const volume = actualWalkingRef.current ? 0.6 : 0.8;
            const rate = actualWalkingRef.current
                ? footstepRate(hSpeedRef.current, WALK_SPEED)
                : footstepRate(hSpeedRef.current, SPRINT_SPEED);

            const stepSound = soundManager.playPositional("step", playerGroupRef.current, volume, 5, 1.0, 50, false);
            if (stepSound) {
                soundManager.setPlaybackRate(stepSound, rate);
            }
        },
        [audioFlag, playerGroupRef.current]
    );

    // Load animation configuration dynamically
    useEffect(() => {
        if (animConfig) return; // Already loaded!
        fetch("skins/animations.json")
        .then((res) => res.json())
        .then((d) => setPlayerAnimations(d.Melee))
        .catch((err) => debugError("PlayerController failed to load animations.json", err));
    }, [animConfig, setPlayerAnimations]); // Lock animation states during jump phase

    // Camera state — owned by CameraController (pure function, no React)
    const cameraState = useRef(createInitialCameraState());
    const lastPinchDist = useRef(0);

    // Mouse/touch input handlers — delegate to CameraController.updateCameraInput
    useEffect(() => {
        if (gameState !== "PLAYING") return;

        const onMouseMove = (e) => {
            if (document.pointerLockElement) {
                updateCameraInput(cameraState.current, {
                    rotationY: -e.movementX * 0.002,
                    rotationX: -e.movementY * 0.002,
                });
            }
        };

        const onWheel = (e) => {
            updateCameraInput(cameraState.current, {
                zoomDelta: e.deltaY * 0.01,
            });
        };

        const onTouchStart = (e) => {
            if (e.touches.length === 2) {
                const dist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
                updateCameraInput(cameraState.current, {
                    pinchDelta: 0,
                    isTouchDevice: true,
                });
            }
        };

        const onTouchMove = (e) => {
            if (e.touches.length === 2) {
                const dist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
                const delta = (lastPinchDist.current - dist) * 0.05;
                updateCameraInput(cameraState.current, {
                    pinchDelta: delta,
                });
                lastPinchDist.current = dist;
            }
        };

        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("wheel", onWheel);
        window.addEventListener("touchstart", onTouchStart);
        window.addEventListener("touchmove", onTouchMove);

        return () => {
            window.removeEventListener("mousemove", onMouseMove);
            window.removeEventListener("wheel", onWheel);
            window.removeEventListener("touchstart", onTouchStart);
            window.removeEventListener("touchmove", onTouchMove);
        };
    }, [gameState]);

    // Teleport: compute target in the subscriber, apply in useFrame (outside physics step)
    const pendingTeleport = useRef(null); // { x, y, z } or null
    const pendingRespawn = useRef(false); // true → move to lobby next frame

    useEffect(() => {
        const unsubscribe = useGameStore.subscribe(
            (state) => state.teleportCount,
            (count) => {
                if (count > 0) {
                    if (soundManager && soundManager.listener)
                        soundManager.playPositional("teleport", playerGroupRef.current, 1, 10, 1.0, 50, false);

                    // Use custom spawn target if set by spawnPlayerAtRandomLocation, otherwise generate random
                    let tx, tz, ty;
                    const target = useGameStore.getState().pendingTeleportTarget;
                    if (target) {
                        tx = target.x;
                        tz = target.z;
                        ty = target.y;
                        // DON'T clear here — useFrame needs it; clear only after confirm
                    } else {
                        // Replicate cereal box positions (must match Arena.jsx seededRandom(42))
                        const seededRandom = (seed) => {
                            let s = seed;
                            return () => {
                                s = (s * 9301 + 49297) % 233280;
                                return s / 233280;
                            };
                        };
                        const rand = seededRandom(42);
                        const cerealPositions = [];
                        for (let i = 0; i < 20; i++) {
                            let bx,
                                bz,
                                valid = false,
                                attempts = 0;
                            while (!valid && attempts < 100) {
                                bx = (rand() - 0.5) * 520;
                                bz = (rand() - 0.5) * 520;
                                attempts++;
                                if (Math.abs(bx) < 45 && bz > -75 && bz < 30) continue;
                                let ok = true;
                                for (const b of cerealPositions) {
                                    if (Math.hypot(bx - b.x, bz - b.z) < 42) {
                                        ok = false;
                                        break;
                                    }
                                }
                                if (ok) valid = true;
                            }
                            if (valid) cerealPositions.push({x: bx, z: bz});
                        }

                        const TABLE_HALF = 280;
                        const PLATFORM_ZONES = [
                            {cx: 0, cz: 0, rx: 50, rz: 35},
                            {cx: 0, cz: -45, rx: 40, rz: 20},
                            {cx: 0, cz: -22.5, rx: 12, rz: 15},
                        ];
                        const SAFE_DIST = 22;

                        let placed = false;
                        for (let attempt = 0; attempt < 200; attempt++) {
                            tx = (Math.random() - 0.5) * TABLE_HALF * 2;
                            tz = (Math.random() - 0.5) * TABLE_HALF * 2;
                            let inZone = false;
                            for (const z of PLATFORM_ZONES) {
                                if (Math.abs(tx - z.cx) < z.rx && Math.abs(tz - z.cz) < z.rz) {
                                    inZone = true;
                                    break;
                                }
                            }
                            if (inZone) continue;
                            let tooClose = false;
                            for (const b of cerealPositions) {
                                if (Math.hypot(tx - b.x, tz - b.z) < SAFE_DIST) {
                                    tooClose = true;
                                    break;
                                }
                            }
                            if (tooClose) continue;
                            placed = true;
                            break;
                        }
                        if (!placed) {
                            tx = 0;
                            tz = 80;
                        }
                        ty = 15; // 15m above arena floor
                    }

                    // Store target — useFrame will apply it outside the physics step
                    pendingTeleport.current = {x: tx, y: ty, z: tz};

                    // Lock pointer and set game state to playing
                    try {
                        gl.domElement.requestPointerLock();
                    } catch {
                        debugWarn("Pointer lock request failed (needs user gesture)");
                    }
                    useGameStore.getState().setGameState("PLAYING");
                }
            }
        );
        return unsubscribe;
    }, [gl]);

    // Respawn handler (teleport back to platform 1)
    useEffect(() => {
        const unsubscribe = useGameStore.subscribe(
            (state) => state.respawnCount,
            (count) => {
                if (count > 0 && rigidBodyRef.current) {
                    pendingRespawn.current = true;
                }
            }
        );
        return unsubscribe;
    }, [gl]);

    // --- SKIN SYNC ---
    // Sends our skin to the server on connect AND whenever it changes.
    // This ensures the server knows our skin from the start.
    useEffect(() => {
        if (sendUpdate && selectedSkin) {
            sendUpdate({skin: selectedSkin});
        }
    }, [selectedSkin, sendUpdate]);

    // Also send skin immediately on mount (in case it's the default and hasn't "changed")
    useEffect(() => {
        if (sendUpdate && selectedSkin) {
            sendUpdate({skin: selectedSkin});
        }
    }, [sendUpdate]); // Only run once on mount

    // Knockback effect listener
    useEffect(() => {
        if (knockbackCount > 0 && rigidBodyRef.current) {
            const setIsStunned = useGameStore.getState().setIsStunned;
            setIsStunned(true);

            const forceMultiplier = knockbackForce;
            const normalizedForce = Math.min(1, forceMultiplier / 250);
            // 1. Horizontal push
            externalForce.current.set(knockbackDir.x * forceMultiplier, 0, knockbackDir.z * forceMultiplier);

            // 2. Vertical pop — scaled proportionally to the knockback force
            const currentVel = rigidBodyRef.current.linvel();
            const safeCurVX = Number.isFinite(currentVel.x) ? currentVel.x : 0;
            const safeCurVZ = Number.isFinite(currentVel.z) ? currentVel.z : 0;
            rigidBodyRef.current.setLinvel(
                {
                    x: safeCurVX,
                    y: 55 * normalizedForce,
                    z: safeCurVZ,
                },
                true
            );

            soundManager.playPositional("hit", playerGroupRef.current, 1, 5, 1.0, 50, false);

            // Yield control for 1.2s to allow the flight to finish
            setTimeout(() => setIsStunned(false), 1200);
        }
    }, [knockbackCount]);

    //logs useFrame time to console
    //console.time("useFrame");
    useFrame((state, delta) => {
        // Allow camera to update in both PLAYING and PAUSED states
        const isActive = gameState === "PLAYING" || gameState === "PAUSED";
        if (!isActive || !rigidBodyRef.current || !playerGroupRef.current) {
            // Publish the player's world position even when the match isn't live. Power-up
            // pickup is distance-based against this value, so if it stays stale while the
            // menu camera orbits, coins spawned before START can never be collected.
            if (rigidBodyRef.current) {
                const t = rigidBodyRef.current.translation();
                if (Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.z)) {
                    setLocalPlayerWorldPos(t);
                    useGameStore.getState().setPlayerPosition(t);
                }
            }
            return;
        }

        const keys = getKeys();
        const gp = poll ? poll(0.016) : null;
        // Button 9 = pause / resume (like ESC) — decaptures mouse, loads pause menu, disables movement
        if (gp && gp.buttons[9] && gp.buttons[9].pressed && gp.edges && gp.edges[9]) {
            const current = useGameStore.getState().game.state;
            if (current === "MENU") {
                // Resume: close menu, restore sound, lock pointer
                useGameStore.getState().setGameState("PLAYING");
                useGameStore.getState().setMasterVolume(1.0);
                try {
                    gl.domElement.requestPointerLock();
                } catch {}
            } else {
                // Pause: open menu, mute sound, exit pointer lock
                useGameStore.getState().setGameState("PAUSED");
                useGameStore.getState().setMasterVolume(0.0);
                if (document.pointerLockElement) document.exitPointerLock();
            }
        }
        // Gamepad right stick look (retains mouse)
        if (gp && (Math.abs(gp.axes.rx) > 0.15 || gp.axes.rtPressed || Math.abs(gp.axes.rt) > 0.15)) {
            updateCameraInput(cameraState.current, {
                rotationX: -gp.axes.rx * 0.05,
                rotationY: -(gp.axes.rt || 0) * 0.05,
            });
        }
        if (gp) {
            const active =
                Math.abs(gp.axes.lx) > 0.15 ||
                Math.abs(gp.axes.ly) > 0.15 ||
                Math.abs(gp.axes.rx) > 0.15 ||
                Math.abs(gp.axes.ry) > 0.15 ||
                Math.abs(gp.axes.rt) > 0.15 ||
                gp.axes.rtPressed ||
                gp.edges.length > 0 ||
                gp.buttons.some((b) => b.pressed);
            if (active)
                debugLog(
                    "gamepad",
                    "axes:",
                    {
                        lx: gp.axes.lx.toFixed(2),
                        ly: gp.axes.ly.toFixed(2),
                        rx: gp.axes.rx.toFixed(2),
                        ry: gp.axes.ry.toFixed(2),
                        rt: gp.axes.rt.toFixed(2),
                        rtPressed: gp.axes.rtPressed,
                    },
                    "edges:",
                    gp.edges,
                    "buttons:",
                    gp.buttons.map((b, i) => (b.pressed ? i : null)).filter((x) => x !== null)
                );
        }
        // P1-#11: snapshot the translation ONCE into plain numbers. Reading the
        // live Rapier proxy repeatedly (and re-reading it inside callbacks) risks
        // touching the WASM object while the solver holds it -> "recursive use of
        // an object detected which is already in use" / unsafe aliasing.
        const translation = snapTranslation(rigidBodyRef.current.translation());

        // SAFETY: If physics returns NaN, hard-reset to the lobby instead of
        // returning early. Returning early leaves the corrupt NaN body in the world:
        // attached PositionalAudio nodes keep a NaN world matrix and three throws
        // "linearRampToValueAtTime non-finite" on EVERY render, forever.
        if (!translation) {
            try {
                rigidBodyRef.current.setTranslation({x: 0, y: 103, z: 0}, true);
                rigidBodyRef.current.setLinvel({x: 0, y: 0, z: 0}, true);
                rigidBodyRef.current.setAngvel({x: 0, y: 0, z: 0}, true);
                worldVelocityRef.current.set(0, 0, 0);
                setLocalPlayerWorldPos({x: 0, y: 103, z: 0});
                useGameStore.getState().setPlayerPosition({x: 0, y: 103, z: 0});
            } catch {}
            return;
        }

        // Update shared player position for power-up distance pickup — but NEVER
        // publish a NaN/Infinity translation. One corrupt broadcast poisons
        // getLocalPlayerWorldPos() consumers (bots chase NaN -> their kinematic
        // bodies go NaN -> their meshes + attached PositionalAudios go NaN ->
        // panner.linearRampToValueAtTime throws every frame, forever).
        setLocalPlayerWorldPos(translation);
        // Share the same snapshot with the store so the sun rig can follow the player
        useGameStore.getState().setPlayerPosition(translation);
        // Publish horizontal velocity so CPU bots can run a Newtonian impact resolution
        // (who's driving into whom) instead of blindly knocking back whatever they touch.
        if (Number.isFinite(worldVelocityRef.current?.x) && Number.isFinite(worldVelocityRef.current?.z)) {
            setLocalPlayerWorldVel(worldVelocityRef.current);
        }
        // Only update debug ripple position when debug mode is active
        if (useGameStore.getState().debugRipple.enabled) {
            useGameStore.getState().setRippleDebugPosition({x: translation.x, y: translation.y, z: translation.z});
        }

        // Apply pending teleport OUTSIDE the physics step (setTranslation during step is ignored)
        // P1-#9: sanitized + retry-capped. Unbounded re-apply of a corrupt target
        // would setTranslation(NaN) forever — poisoning the body and every attached
        // PositionalAudio (linearRamp throws every frame).
        if (pendingTeleport.current) {
            const raw = pendingTeleport.current;
            const t = sanitizeTeleportTarget(raw);
            if (!t) {
                pendingTeleport.current = null;
                teleportRetries.current = 0;
                try {
                    useGameStore.getState().setPendingTeleportTarget(null);
                } catch {}
            } else if ((teleportRetries.current = (teleportRetries.current || 0) + 1) > 60) {
                pendingTeleport.current = null;
                teleportRetries.current = 0;
                try {
                    useGameStore.getState().setPendingTeleportTarget(null);
                } catch {}
                debugWarn("Teleport target unreachable after 60 frames — dropping it");
            } else {
                const current = rigidBodyRef.current.translation();
                const cx = Number(current?.x),
                    cy = Number(current?.y),
                    cz = Number(current?.z);
                if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz)) {
                    // Corrupt body — force it back onto the target and zero all motion.
                    try {
                        rigidBodyRef.current.setTranslation(t, true);
                        rigidBodyRef.current.setLinvel({x: 0, y: 0, z: 0}, true);
                        rigidBodyRef.current.setAngvel({x: 0, y: 0, z: 0}, true);
                    } catch {}
                } else {
                    const dx = cx - t.x,
                        dy = cy - t.y,
                        dz = cz - t.z;
                    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

                    // Only clear when actually at target (within 0.5m) — otherwise re-apply
                    if (dist < 0.5) {
                        pendingTeleport.current = null;
                        teleportRetries.current = 0;
                        try {
                            useGameStore.getState().setPendingTeleportTarget(null);
                        } catch {}
                        debugLog("teleport", `✅ Teleport confirmed at (${t.x.toFixed(1)}, ${t.y}, ${t.z.toFixed(1)})`);
                    } else {
                        // Re-apply: wake, translate, zero velocity — loop keeps firing
                        try {
                            rigidBodyRef.current.wakeUp();
                            rigidBodyRef.current.setTranslation({x: t.x, y: t.y, z: t.z}, true);
                            rigidBodyRef.current.setLinvel({x: 0, y: 0, z: 0}, true);
                            rigidBodyRef.current.setAngvel({x: 0, y: 0, z: 0}, true);
                        } catch {}

                        if (sendUpdate) sendUpdate({pos: [t.x, t.y, t.z], force: true});
                    }
                }
            }
        } // end pendingTeleport

        // Check power-up expiration
        const powerUp = useGameStore.getState().powerUp;
        if (powerUp && Date.now() >= powerUp.expiresAt) {
            useGameStore.getState().clearPowerUp();
        }

        // Apply pending respawn (death or restart → lobby Platform 1)
        if (pendingRespawn.current) {
            pendingRespawn.current = false;
            useGameStore.getState().clearPowerUp();
            rigidBodyRef.current.wakeUp();
            rigidBodyRef.current.setTranslation({x: 0, y: 103, z: 0}, true);
            rigidBodyRef.current.setLinvel({x: 0, y: 0, z: 0}, true);
            rigidBodyRef.current.setAngvel({x: 0, y: 0, z: 0}, true);
            cameraState.current.smoothRotY = 0;
            targetRotationY.current = 0;
            if (playerGroupRef.current) {
                playerGroupRef.current.rotation.y = 0;
            }
            try {
                gl.domElement.requestPointerLock();
            } catch {
                debugWarn("Pointer lock request failed");
            }
            if (sendUpdate) sendUpdate({pos: [0, 103, 0], force: true});
            return;
        }

        const playerPos = translation;

        // Kill Plane
        if (playerPos.y < -250) {
            rigidBodyRef.current.setTranslation({x: 0, y: 103, z: 0}, true);
            rigidBodyRef.current.setLinvel({x: 0, y: 0, z: 0}, true);
            cameraState.current.smoothRotY = 0;
            targetRotationY.current = 0;

            if (playerGroupRef.current) {
                playerGroupRef.current.rotation.y = 0; // Match targetRotationY
            }
            if (sendUpdate) sendUpdate({pos: [0, 103, 0], force: true});
            return;
        }

        // P0-#3: freeze the simulation unless the state is a live-play state.
        // The old check only froze MENU: PAUSED kept running movement, setLinvel,
        // ground/camera casts, loop sounds and net broadcasts — burning CPU,
        // desyncing reconciliation, and stepping on half-torn-down graphs.
        const liveState = useGameStore.getState().game.state;
        const menuOpen = liveState === "MENU";
        const simPaused = !SIM_RUNNING_STATES.has(liveState);
        if (simPaused) {
            // Silence movement loops so PAUSED doesn't keep panning 3D audio.
            stopLoopSound(slideState.current.slideSoundRef);
            return;
        }
        // Input Aggregation (Keyboard + Mobile) — locked during dash.
        // Every contributor is sanitized: undefined gamepad axes (disconnected pad),
        // NaN mobile input, or a corrupt store value would otherwise produce NaN
        // velocity -> NaN body -> NaN mesh -> PositionalAudio panner throws forever.
        const finiteNum = (v) => {
            const n = Number(v);
            return Number.isFinite(n) ? n : 0;
        };
        let moveX, moveZ, walkingInput, jumpingInput, slidingInput;
        if (isDashing.current || menuOpen) {
            moveX = 0;
            moveZ = 0;
            walkingInput = false;
            jumpingInput = false;
            slidingInput = false;
        } else {
            // Use shared characterControl computeVelocity for movement
            const moveInput = {
                w: keys.forward ? 1 : 0,
                a: keys.left ? 1 : 0,
                s: keys.backward ? 1 : 0,
                d: keys.right ? 1 : 0,
                mobileInputX: finiteNum(mobileInput.x),
                mobileInputY: finiteNum(mobileInput.y),
                gpAxesLx: gp ? finiteNum(gp.axes.lx) : 0,
                gpAxesLy: gp ? finiteNum(gp.axes.ly) : 0,
            };
            // walkingInput must be determined BEFORE calling getSpeed
            walkingInput = !!(keys.walk || mobileInput.walk || (gp && gp.buttons[6] && gp.buttons[6].pressed));
            const speed = walkingInput ? getWalkSpeed() : getSprintSpeed();
            // Assign to existing variables (no const/let - they're already declared above)
            const vel = computeVelocity(moveInput, rotationY.current, speed);
            moveX = vel.vx;
            moveZ = vel.vz;
            jumpingInput = !!(keys.jump || mobileInput.jump || (gp && gp.buttons[2] && gp.buttons[2].pressed));
            slidingInput = !!(keys.slide || mobileInput.slide || (gp && gp.buttons[7] && gp.buttons[7].pressed));
        }
        const dashInput = !!(keys.dash || mobileInput.dash || (gp && gp.buttons[1] && gp.buttons[1].pressed));

        // Use dash controller hook — state is owned by the hook, we use returns directly
        // dashResult is initialized with dashResultDefault above; useFrame updates it each frame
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

        // Sync hook results into our initialized variable so JSX always has a defined value
        isDashing.current = dashResult.isDashing;
        dashCooldown.current = dashResult.dashCooldown;
        prevDashInput.current = dashResult.prevDashInput;
        dashDir.current.set(dashResult.dashDir.x, dashResult.dashDir.y, dashResult.dashDir.z);
        dashStartPos.current.set(dashResult.dashStartPos.x, dashResult.dashStartPos.y, dashResult.dashStartPos.z);
        dashSoundRef.current = dashResult.dashSoundRef;
        dashFadeRef.current = dashResult.dashFadeRef;

        // Update visual state from hook return
        if (dashResult.isDashingVisual !== isDashingVisual) {
            isDashingVisual = dashResult.isDashingVisual;
        }

        // Apply visual rotation lock during dash
        if (dashResult.targetRotationY !== null && playerGroupRef.current) {
            const targetQuat = new THREE.Quaternion().setFromAxisAngle(
                new THREE.Vector3(0, 1, 0),
                dashResult.targetRotationY
            );
            playerGroupRef.current.quaternion.copy(targetQuat);
        }

        // Reliable ground detection via ShapeCast (SphereCast)
        // Replaces the single thin RayCast so that standing on edges works correctly
        let currentlyGrounded = false;
        let veryCloseToGround = false;
        // Snapshot origin into plain numbers: feeding live WASM proxies or NaN into castShape
        // traps the query (unreachable) and later triggers unsafe-aliasing panics.
        const probePos =
            playerPos && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.y) && Number.isFinite(playerPos.z)
                ? {x: playerPos.x, y: playerPos.y, z: playerPos.z}
                : null;

        try {
            if (!probePos) throw new Error("skip-ground-probe");
            // Lazy initialize the ground check shape once
            if (playerGroupRef.current && !playerGroupRef.current.userData._groundShape) {
                playerGroupRef.current.userData._groundShape = new rapier.Ball(0.3); // Match player radius
            }

            if (playerGroupRef.current?.userData?._groundShape) {
                const groundShape = playerGroupRef.current.userData._groundShape;
                const shapeRotation = {w: 1.0, x: 0.0, y: 0.0, z: 0.0};
                const rayDirG = {x: 0, y: -1, z: 0};

                // 1. Glue Sensor (Long): Keeps physics stable - extends slightly below capsule bottom
                const glueHit = world.castShape(
                    probePos,
                    shapeRotation,
                    rayDirG,
                    groundShape,
                    0.0,
                    2.5, // Distance from center for 5m pill (bottom is at -2.5), extends 0.1 below
                    true,
                    null,
                    0x00010001,
                    null,
                    rigidBodyRef.current
                );
                currentlyGrounded = glueHit !== null;

                // 2. Impact Sensor (Longer): Triggers landing animation EARLIER (when higher above ground)
                // Must be LONGER than glue sensor so it detects ground first
                const impactHit = world.castShape(
                    probePos,
                    shapeRotation,
                    rayDirG,
                    groundShape,
                    0.0,
                    3.0, // Longer distance (3.0 > 2.6) so it hits ground FIRST
                    true,
                    null,
                    0x00010001,
                    null,
                    rigidBodyRef.current
                );
                veryCloseToGround = impactHit !== null;
            }
        } catch {
            // Fallback if castShape fails for some reason during hot-reload
            currentlyGrounded = false;
        }

        // Sync refs for the footstep callback (stable useCallback outside useFrame)
        currentlyGroundedRef.current = currentlyGrounded;

        // 1. PHASE HANDLING: Freeze player during PREMATCH and DROP
        if (matchPhase === "PREMATCH" || (matchPhase === "DROP" && countdown > 0)) {
            rigidBodyRef.current.setLinvel({x: 0, y: 0, z: 0}, true);
            return;
        }

        // moveX/moveZ from computeVelocity are ALREADY world-space velocities (rotated by camRot).
        // Use them directly - no need to build a direction vector.
        const moving = moveX !== 0 || moveZ !== 0;

        // DEBUG: Only log if we are moving or if we just stopped
        if (moving || isMoving) {
            // debugLog(`[Move Debug] moveX: ${moveX.toFixed(2)}, moveZ: ${moveZ.toFixed(2)}, moving: ${moving}`);
        }

        // 2. SLIDE LOGIC (using useSlideController hook)
        const slideResult = useSlideController({
            slidingInput,
            isSliding: slideState.current.isSliding,
            currentlyGrounded,
            moving,
            walkingInput,
            slideCooldown: slideState.current.slideCooldown,
            rigidBodyRef,
            playerGroupRef,
            delta,
            powerUp,
            audioFlag,
            soundManager,
            slideTimer: slideState.current.slideTimer,
            intendedSlideDuration: slideState.current.intendedSlideDuration,
            slideSoundRef: slideState.current.slideSoundRef,
            slideFadeRef: slideState.current.slideFadeRef,
        });

        // Update slide state from hook
        slideState.current.isSliding = slideResult.isSliding;
        slideState.current.slideCooldown = slideResult.slideCooldown;
        slideState.current.slideTimer = slideResult.slideTimer;
        slideState.current.intendedSlideDuration = slideResult.intendedSlideDuration;
        slideState.current.slideSoundRef = slideResult.slideSoundRef;
        slideState.current.slideFadeRef = slideResult.slideFadeRef;

        // Update React state for UI
        if (slideResult.isSliding !== isSliding) {
            isSliding = slideResult.isSliding;
        }

        // Mirror for collision handler
        isSlidingRef.current = slideResult.isSliding;

        // 3. PASSIVE REGENERATION (Heals if not damaged for 5s)
        if (Date.now() - lastDamageTime.current > 5000 && playerHealth < 100) {
            healPlayer(10 * delta); // Heal 10 HP per second
        }

        const currentPowerUp = useGameStore.getState().powerUp;
        const hasSpeedPowerUp = currentPowerUp?.category === "speed";
        const speedMultiplier = hasSpeedPowerUp
            ? getPowerUpEffect("speed", currentPowerUp.rarity, "speedMultiplier")
            : 1;
        const slideSpeed = PLAYER_BASELINE.movement.slideSpeed;
        const speed = slideState.current.isSliding
            ? slideSpeed * speedMultiplier
            : (walkingInput ? WALK_SPEED : SPRINT_SPEED) * speedMultiplier;

        // apply speed and rotation to direction
        if (direction.lengthSq() > 0) {
            direction.normalize().multiplyScalar(speed).applyAxisAngle(upAxis, rotationY.current);
        }

        const currentVelocity = rigidBodyRef.current.linvel();

        // --- VELOCITY-BASED ANIMATION STATE ---
        // Tie animations to actual horizontal velocity, not input.
        // If the player is blocked by an obstacle (velocity ≈ 0), no walk/run animation plays.
        // If running but velocity is low (blocked sideways), walk animation plays instead.
        const hSpeed = Math.sqrt(currentVelocity.x * currentVelocity.x + currentVelocity.z * currentVelocity.z);
        hSpeedRef.current = hSpeed; // Sync for animation speed in PlayerModel
        const ACTUAL_MOVE_THRESHOLD = 0.5; // m/s — below this, no walk/run animation
        const WALK_SPEED_THRESHOLD = WALK_SPEED * 0.6; // below this = walk, above = run
        const actualMoving = hSpeed > ACTUAL_MOVE_THRESHOLD && currentlyGrounded && jumpPhase === "none";
        const actualWalking = actualMoving && hSpeed < WALK_SPEED_THRESHOLD;
        actualWalkingRef.current = actualWalking;

        // Compute travel direction from velocity (world space) for jump state machine
        // This ensures double jump direction matches actual movement, not camera-relative input
        let travelDir = "for";
        if (hSpeed > 0.1) {
            // Project velocity onto character's local forward/back axes
            // Character forward in world space
            const charForwardX = -Math.sin(rotationY.current);
            const charForwardZ = -Math.cos(rotationY.current);
            const velDotForward = currentVelocity.x * charForwardX + currentVelocity.z * charForwardZ;
            travelDir = velDotForward >= 0 ? "for" : "bac";
        } else {
            // Fallback to moveDir when stationary
            travelDir = moveDir;
        }

        // Ground detection already calculated above

        // --- JUMP STATE MACHINE (shared) via useJumpController hook ---
        const jumpResult = useJumpController(jumpState.current, {
            currentlyGrounded,
            veryCloseToGround,
            jumpingInput,
            walkingInput,
            moveDir: travelDir, // Use travel direction for jump logic
            currentVelocity,
            animConfig,
            powerUp,
            delta,
        });

        // Store jumpResult in ref for access in JSX
        jumpResultRef.current = jumpResult;

        // Apply physics jump if triggered by hook
        if (jumpResult.applyPhysicsJump) {
            const safeCurVX = Number.isFinite(currentVelocity.x) ? currentVelocity.x : 0;
            const safeCurVZ = Number.isFinite(currentVelocity.z) ? currentVelocity.z : 0;
            rigidBodyRef.current.setLinvel({x: safeCurVX, y: jumpResult.physicsJumpVelocity, z: safeCurVZ}, true);
        }

        // Increment jump transition ID if needed
        if (jumpResult.jumpTransitionIdIncrement) {
            jumpTransitionId += 1;
        }

        // Update jump count state from mutated state
        if (jumpResult.jumpCount !== jumpCount) {
            jumpCount = jumpResult.jumpCount;
        }

        // Update phase state from mutated state
        if (jumpResult.jumpPhase !== jumpPhase) {
            jumpPhase = jumpResult.jumpPhase;
        }

        // Sync refs for footstep callback
        currentPhaseRef.current = jumpResult.jumpPhase;
        // Note: jumpLock, physicsJumpTriggered, prevJumpingInput, jumpTimer are now in jumpState.current

        // Apply Horizontal Velocity ONLY (preserve vertical velocity)
        // ADDITION: Apply and decay external forces (knockback)
        let finalX, finalZ;
        if (isDashing.current) {
            // Use dashResult from hook for velocity
            finalX = dashResult.finalX;
            finalZ = dashResult.finalZ;
        } else {
            // moveX/moveZ are already world-space velocities from computeVelocity
            finalX = moveX + externalForce.current.x;
            finalZ = moveZ + externalForce.current.z;
        }
        const finalY = rigidBodyRef.current.linvel().y;

        // Sanitize velocity components to prevent NaN from reaching Rapier (causes "unreachable" WASM error)
        const safeX = Number.isFinite(finalX) ? finalX : 0;
        const safeY = Number.isFinite(finalY) ? finalY : 0;
        const safeZ = Number.isFinite(finalZ) ? finalZ : 0;

        // Gate velocity application at 30Hz to match server simulation rate.
        // Applying setLinvel every frame (~60fps) causes divergence from server's 30Hz steps.
        // linearDamping={0.5} on the RigidBody matches server's Rapier damping exactly.
        physicsAccumulator.current = (physicsAccumulator.current || 0) + delta;
        if (physicsAccumulator.current >= 0.0333) {
            physicsAccumulator.current -= 0.0333;
            rigidBodyRef.current.setLinvel({x: safeX, y: safeY, z: safeZ}, true);
        }

        // Decay the external force quickly
        externalForce.current.multiplyScalar(Math.max(0, 1 - 8 * delta));
        if (externalForce.current.lengthSq() < 0.1) externalForce.current.set(0, 0, 0);

        // Sync movement direction for animations with hysteresis
        // Use actual velocity-based state, not input-based state
        if (actualMoving !== isMoving) isMoving = actualMoving;
        if (actualWalking !== isWalking) isWalking = actualWalking;
        // Keep ref in sync for collision handler (avoids stale closure)
        isSlidingRef.current = isSliding;
        // Propagate sliding state to physics body so TinCan can read it
        if (rigidBodyRef.current) {
            rigidBodyRef.current.userData = {...rigidBodyRef.current.userData, isSliding: isSlidingRef.current};
        }

        // Update store with current movement state for post-effects system
        useGameStore.getState().setPlayerMovement(moving, isDashing.current);

        // Contextual movement: Backwards logic
        // Determine if we should walk backwards based on mesh forward vs camera forward
        // P1-#12: reuse scratch vectors instead of allocating two per frame.
        const meshForward = scratchMeshForward.set(0, 0, 1).applyQuaternion(playerGroupRef.current.quaternion);
        const camForward = scratchCamForward.set(0, 0, -1).applyAxisAngle(upAxis, rotationY.current);

        // dot > 0.3 defines a VERY generous ~144-degree detection zone
        // We use a significant hysteresis (0.0 vs 0.3) so that once you start backing up,
        // it's very "sticky" and won't flip until you face almost sideways to the camera.
        const dotThreshold = moveDir === "bac" ? -0.2 : 0.3;
        const facingAwayFromCamera = meshForward.dot(camForward) > dotThreshold;
        const isInputBack = moveZ > 0.05;
        const shouldBackUp = isInputBack && facingAwayFromCamera;

        let currentMoveDir = "for";
        if (!isDashing.current) {
            if (moving) {
                if (shouldBackUp) {
                    currentMoveDir = "bac";
                    targetRotationY.current = rotationY.current + Math.PI;
                } else {
                    currentMoveDir = "for";
                    targetRotationY.current = Math.atan2(moveX, moveZ);
                }
            }

            // Smoothly rotate the visual mesh towards the target heading
            if (playerGroupRef.current) {
                // P1-#12: reuse the shared quaternion scratch.
                scratchQuat.setFromAxisAngle(upAxis, targetRotationY.current);
                playerGroupRef.current.quaternion.slerp(scratchQuat, 0.2);
            }
        }

        if (currentMoveDir !== moveDir) moveDir = currentMoveDir;

        // --- NETWORKING: BROADCAST INPUT & POSITION — Delegated to NetworkBroadcaster ---
        const networkResult = stepNetwork({
            rigidBodyRef,
            sendUpdate,
            inputState: {
                w: !!keys.forward,
                a: !!keys.left,
                s: !!keys.backward,
                d: !!keys.right,
                jump: jumpingInput,
                walk: walkingInput,
                dash: dashInput,
                slide: slidingInput,
                moving,
                moveDir: currentMoveDir,
                jumpPhase,
            },
            rotationY: cameraState.current.smoothRotY,
            facingRot: targetRotationY.current,
            delta,
            netState: netState.current,
            gameState: useGameStore.getState().game.state,
        });

        // Update netTick from NetworkBroadcaster state
        netTick.current = netState.current.netTick;

        // ----------------------------------------------------
        // CAMERA LOGIC — Delegated to CameraController (pure function)
        // ----------------------------------------------------

        // Apply camera joystick input from store (touch devices)
        const camInput = useGameStore.getState().cameraInput;
        if (camInput.x !== 0 || camInput.y !== 0) {
            updateCameraInput(cameraState.current, {
                rotationY: camInput.x,
                rotationX: camInput.y,
            });
            // Reset after applying so it doesn't compound
            useGameStore.getState().setCameraInput({x: 0, y: 0});
        }

        // Delegate all camera math to CameraController.stepCamera
        const cameraResult = stepCamera({
            playerPos: {x: playerPos.x, y: playerPos.y, z: playerPos.z},
            rotationY: cameraState.current.smoothRotY,
            rotationX: cameraState.current.smoothRotX,
            delta,
            cameraState: cameraState.current,
            castShape: {
                createShape: (radius) => new rapier.Ball(radius),
                cast: (origin, rot, vel, shape, maxToi, excludeBody) =>
                    world.castShape(
                        origin,
                        rot,
                        vel,
                        shape,
                        1.0,
                        maxToi,
                        false,
                        null,
                        0x00010001,
                        null,
                        excludeBody || rigidBodyRef.current
                    ),
                castRay: (ray, maxToi, excludeBody) =>
                    world.castRay(ray, maxToi, false, null, 0x00010001, null, excludeBody || rigidBodyRef.current),
                excludeRigidBody: rigidBodyRef.current,
            },
        });

        // Apply camera position from CameraController result
        if (!isNaN(cameraResult.cameraPos.x) && !isNaN(cameraResult.cameraPos.y) && !isNaN(cameraResult.cameraPos.z)) {
            camera.position.copy(cameraResult.cameraPos);

            // Hide player model if camera is squished against the wall
            if (playerGroupRef.current) {
                playerGroupRef.current.visible = cameraResult.playerVisible;
            }
        }

        // Look past the shoulder into the distance so the crosshair points at the world
        // Use lookTarget from CameraController (computed from smoothedTarget = player position)
        // NOT from cameraPos (which would orbit around world origin)
        camera.lookAt(cameraResult.lookTarget);

        // Track World Velocity for Newtonian Prediction
        const currentVel = rigidBodyRef.current.linvel();
        worldVelocityRef.current.set(currentVel.x, currentVel.y, currentVel.z);

        // Memory: Save velocity from frame BEFORE impact
        if (isSliding && !preImpactVelocity.current.lengthSq()) {
            preImpactVelocity.current.copy(worldVelocityRef.current);
        } else if (!isSliding) {
            preImpactVelocity.current.set(0, 0, 0);
        }

        // --- VICTIM AUTHORITY ---
        // If we were recently hit, we need to send our position more frequently
        // to ensure everyone else's "Magnet" knows where we actually landed.
        if (knockbackCount > 0 && netTick.current % 2 === 0) {
            const pos = rigidBodyRef.current.translation();
            sendUpdate({
                pos: [pos.x, pos.y, pos.z],
                rot: targetRotationY.current,
                skin: selectedSkin,
            });
        }
    });
    //logs useFrame time to console
    //console.timeEnd("useFrame");

    /**
     * NEWTONIAN KNOCKBACK
     * Applies a physical impulse to the character.
     */

    const impactTracker = useRef(new Set());

    const handleCollision = (e) => {
        try {
            if (!rigidBodyRef.current) return;

            // Only react to collisions with physics bodies that have a userData flag
            const other = e.other.rigidBody;
            if (!other || !other.userData) return;

            // Only process impacts with players, tin cans, and bot opponents
            const isPlayer = other.userData?.type === "player";
            const isBot = other.userData?.type === "bot-player";
            const isTinCan = other.userData?.type === "tinCan";
            if (!isPlayer && !isBot && !isTinCan) return;

            // Snapshot the WASM refs ONCE into plain numbers.
            let attackerSnap, victimSnap, attackerVelSnap;
            try {
                const a = rigidBodyRef.current.translation();
                const v = other.translation();
                const av = other.linvel();
                if (![a.x, a.y, a.z, v.x, v.y, v.z, av.x, av.z].every(Number.isFinite)) return;
                attackerSnap = {x: a.x, y: a.y, z: a.z};
                victimSnap = {x: v.x, y: v.y, z: v.z};
                attackerVelSnap = {x: av.x, z: av.z};
            } catch {
                return;
            }

            // Delegate slide impact resolution to CollisionHandler (pure function)
            const collisionResult = handleCollisionShared({
                event: e,
                attacker: {
                    id: "local",
                    body: rigidBodyRef.current,
                    sliding: slideState.current.isSliding,
                    velocity: worldVelocityRef.current,
                    powerUp,
                    playerGroupRef,
                    slideStateRef: slideState.current,
                },
                victim: {
                    id: other.userData?.id,
                    body: other,
                    sliding: other.userData?.isSliding,
                    velocity: attackerVelSnap,
                    isBot,
                    isTinCan,
                    playerGroupRef: null,
                    rigidBodyRef: {current: other},
                },
                world,
                soundManager,
                triggerRipple,
                triggerSlideImpact,
                addShockwave,
                sendUpdate,
                PLAYER_BASELINE,
                getPowerUpEffect,
                applyBotKnockback,
                damageBot,
                impactTracker: impactTracker.current,
            });

            // Bot-specific routing stays in PlayerController (not in CollisionHandler)
            if (isBot && collisionResult.victimKnockback && slideState.current.isSliding) {
                const slidePowerUp = useGameStore.getState().powerUp;
                const hasSlidePowerUp = slidePowerUp?.category === "slide";
                const blastPowerMultiplier = hasSlidePowerUp
                    ? getPowerUpEffect("slide", slidePowerUp.rarity, "blastPowerMultiplier")
                    : 1;
                const BLAST_POWER = PLAYER_BASELINE.knockback.baseBlastPower * blastPowerMultiplier;

                const botVel = getBotVelocity(other.userData.id) || {x: 0, z: 0};
                const bvx = Number(botVel.x ?? 0);
                const bvz = Number(botVel.z ?? 0);
                const impact = resolveImpact(
                    {
                        x: attackerSnap.x,
                        z: attackerSnap.z,
                        vx: worldVelocityRef.current.x,
                        vz: worldVelocityRef.current.z,
                    },
                    {
                        x: victimSnap.x,
                        z: victimSnap.z,
                        vx: Number.isFinite(bvx) ? bvx : 0,
                        vz: Number.isFinite(bvz) ? bvz : 0,
                    }
                );
                if (impact.aggressor === "a") {
                    applyBotKnockback(other.userData.id, impact.knockDir, BLAST_POWER);
                    damageBot(other.userData.id, BOT_COMBAT.hitDamage, "local");
                }
            }

            // Victim-side knockback (when a sliding player hits us)
            if (other.userData?.isSliding && !slideState.current.isSliding) {
                const attackerPos = victimSnap;
                const victimPos = attackerSnap;
                const attackerVel = attackerVelSnap;

                const gvx = victimPos.x - attackerPos.x;
                const gvz = victimPos.z - attackerPos.z;
                const gLen = Math.hypot(gvx, gvz);
                const glanceDir =
                    gLen > 1e-4 ? new THREE.Vector3(gvx / gLen, 0, gvz / gLen) : new THREE.Vector3(0, 0, 1);

                const aLen = Math.hypot(attackerVel.x, attackerVel.z);
                const velDir =
                    aLen > 1e-4 ? new THREE.Vector3(attackerVel.x / aLen, 0, attackerVel.z / aLen) : glanceDir.clone();

                const finalDir = new THREE.Vector3().copy(velDir).multiplyScalar(0.7).addScaledVector(glanceDir, 0.3);
                if (finalDir.lengthSq() < 1e-8) finalDir.copy(glanceDir);
                finalDir.normalize();

                const rawMult = other.userData?.slideMultiplier || 1;
                const slideMultiplier = Number.isFinite(rawMult) ? rawMult : 1;
                const attackerSpeed = Math.hypot(attackerVel.x, attackerVel.z);
                const force = Number.isFinite(attackerSpeed) ? Math.max(attackerSpeed * 800 * slideMultiplier, 25) : 25;
                const safeForce = Math.min(force, 50000);

                if (safeForce > 0) {
                    try {
                        soundManager.playPositional("hit", playerGroupRef.current, 1, 5, 1.0, 50, false);
                    } catch {}
                }

                try {
                    if ([finalDir.x, finalDir.z].every(Number.isFinite)) {
                        rigidBodyRef.current.applyImpulse(
                            {
                                x: finalDir.x * safeForce,
                                y: safeForce,
                                z: finalDir.z * safeForce,
                            },
                            true
                        );
                    }
                } catch {}

                triggerRipple();
            }
        } catch {
            /* collision callbacks must never crash the frame */
        }
    };

    return (
        <>
            <RigidBody
                ref={rigidBodyRef}
                position={[0, 110, 0]}
                colliders={false}
                lockRotations={true}
                mass={1}
                linearDamping={0.5}
                ccd={true} // Enable Continuous Collision for sliding
                collisionGroups={0x0002ffff}
                friction={0}
                frictionCombineRule={1}
                restitution={0}
                onCollisionEnter={handleCollision}
                userData={{
                    type: "player",
                    id: "local",
                    isSliding: slideState.current.isSliding,
                    slideMultiplier:
                        powerUp?.category === "slide"
                            ? getPowerUpEffect("slide", powerUp.rarity, "blastPowerMultiplier")
                            : powerUp?.category === "speed"
                            ? getPowerUpEffect("speed", powerUp.rarity, "knockbackReduction")
                            : 1,
                }}>
                {/* UNIFIED COLLIDER (Hidden Debug) */}
                <CapsuleCollider
                    args={[1.5, 1]}
                    position={[0, 0, 0]}
                    friction={0}
                    frictionCombineRule={1}
                    restitution={0}>
                    {/* <mesh>
          <capsuleGeometry args={[1.5, 1]} />
          <meshStandardMaterial color="purple" transparent opacity={0.3} depthTest={false} />
        </mesh> */}
                </CapsuleCollider>

                <group ref={playerGroupRef} name="localPlayer" position={[0, -2.5, 0]}>
                    {dashResult.isDashingVisual ? (
                        <PlayerModel
                            isMoving={true}
                            moveDir="for"
                            jumpPhase={jumpPhase}
                            isSprinting={true}
                            isSliding={false}
                            hSpeed={0}
                            onFootstep={playFootstep}
                            config={animConfig}
                            jumpTransitionId={jumpTransitionId}
                        />
                    ) : (
                        <PlayerModel
                            isMoving={jumpPhase === "none" ? isMoving : true}
                            moveDir={jumpPhase === "none" ? moveDir : jumpResultRef.current.jumpLock?.dir ?? "for"}
                            jumpPhase={jumpPhase}
                            isSprinting={
                                jumpPhase === "none" ? !isWalking : jumpResultRef.current.jumpLock?.sprint ?? false
                            }
                            isSliding={slideState.current.isSliding}
                            hSpeed={hSpeedRef.current}
                            onFootstep={playFootstep}
                            config={animConfig}
                            jumpTransitionId={jumpTransitionId}
                            jumpResultRef={jumpResultRef}
                        />
                    )}
                </group>
            </RigidBody>
            {/* Contact shadow — scene-level, follows character horizontally */}
            <ContactShadow characterRef={playerGroupRef} isLocalPlayer={true} />
        </>
    );
}
