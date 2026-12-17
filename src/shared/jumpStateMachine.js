/**
 * Jump State Machine — Pure, shared implementation extracted from PlayerController.jsx
 *
 * This is the SINGLE SOURCE OF TRUTH for jump phase logic across:
 * - PlayerController.jsx (client, frame-accurate)
 * - physics-worker.mjs (server, 60Hz ticks)
 * - botBrain.js (server AI, 30Hz decisions)
 *
 * All timing derived from animConfig (data-driven, matches art).
 * No React, Three.js, Rapier, or sound dependencies — pure logic only.
 */

import {PLAYER_BASELINE} from "../config/playerConfig.js";
import {getMaxJumps} from "../config/playerConfig.js";

export const JUMP_PHASES = Object.freeze(["none", "launch", "air", "land", "doublejump"]);

/**
 * Compute max jumps from power-up (matches getMaxJumps in playerConfig)
 */
function computeMaxJumps(powerUp) {
    return getMaxJumps(powerUp);
}

/**
 * Get launch config from animConfig based on sprint state
 */
function getLaunchConfig(animConfig, isSprint) {
    return isSprint ? animConfig?.run_jump : animConfig?.jump;
}

/**
 * Calculate launch duration in seconds from animConfig
 */
function getLaunchDuration(animConfig, isSprint) {
    const config = getLaunchConfig(animConfig, isSprint);
    return config?.launchFrames ? config.launchFrames / 30 : 0.333; // fallback ~10 frames
}

/**
 * Calculate land duration in seconds from animConfig
 */
function getLandDuration(animConfig) {
    const landFrames = animConfig?.jump?.landFrames || 10;
    return landFrames / (30 * 1.6); // matches PlayerController: landFrames / 48
}

/**
 * Calculate dynamic liftoff trigger time (frame 6 = 0.2s snappy feedback)
 * Returns time remaining in launch phase when physics jump should trigger
 */
function getLiftoffTriggerTime(animConfig, isSprint) {
    const config = getLaunchConfig(animConfig, isSprint);
    const launchFrames = config?.launchFrames || 10;
    // Frame 6 (0-indexed: frame 5) = 6/30 = 0.2s
    // triggerTime = max(0.05, (launchFrames - 6) / 30)
    return Math.max(0.05, (launchFrames - 6) / 30);
}

/**
 * Calculate double-jump duration from animConfig
 */
function getDoubleJumpDuration(animConfig, isBack) {
    const config = isBack ? animConfig?.doublejump_back : animConfig?.doublejump;
    const frames = config?.frames || 15;
    const baselineDuration = PLAYER_BASELINE.movement.doubleJumpDuration || 0.5;
    return Math.max(baselineDuration, frames / 30);
}

/**
 * Get physics jump Y-velocity for grounded vs air jump
 */
function getPhysicsJumpVelocity(isGrounded) {
    return isGrounded ? 38 : 30; // matches PlayerController: 38 grounded, 30 air/ledge
}

/**
 * Get double-jump physics Y-velocity
 */
function getDoubleJumpVelocity() {
    return 35; // matches PlayerController
}

/**
 * Main jump state machine step function.
 * MUTATES the state object directly (caller passes a ref).
 *
 * @param {Object} state - Current jump state (MUTATED)
 * @param {string} state.phase - Current phase: "none" | "launch" | "air" | "land" | "doublejump"
 * @param {number} state.jumpCount - Number of jumps used in current air session
 * @param {number} state.jumpTimer - Time remaining in current phase (seconds)
 * @param {boolean} state.physicsJumpTriggered - Whether physics jump has been applied this launch
 * @param {Object} state.jumpLock - { sprint: boolean, dir: "for"|"bac" } locked at jump start
 * @param {boolean} state.prevJumpingInput - Previous frame's jumpingInput (for rising-edge)
 *
 * @param {Object} input - Current frame inputs
 * @param {number} input.delta - Frame delta time (seconds)
 * @param {boolean} input.currentlyGrounded - True if player is on ground (glue sensor)
 * @param {boolean} input.veryCloseToGround - True if player is very close to ground (impact sensor)
 * @param {boolean} input.jumpingInput - True if jump button pressed this frame
 * @param {boolean} input.walkingInput - True if walk modifier held
 * @param {string} input.moveDir - Current move direction: "for" | "bac" | "left" | "right"
 * @param {Object} input.currentVelocity - { x, y, z } current linear velocity
 *
 * @param {Object} config - Configuration
 * @param {Object} config.animConfig - Animation config from JSON (jump, run_jump, doublejump, etc.)
 * @param {Object|null} config.powerUp - Active power-up or null
 *
 * @returns {Object} Actions for this frame (state is mutated in place)
 * @returns {boolean} applyPhysicsJump - Whether to apply physics jump this frame
 * @returns {number} physicsJumpVelocity - Y-velocity to apply if applyPhysicsJump=true
 * @returns {string|null} soundTrigger - "launch" | "land" | "jump" | null
 * @returns {boolean} jumpTransitionIdIncrement - Whether to increment jumpTransitionId
 */
export function stepJumpState(state, input, config) {
    const {animConfig, powerUp} = config;
    const maxJumps = computeMaxJumps(powerUp);

    // Destructure input
    const {delta, currentlyGrounded, veryCloseToGround, jumpingInput, walkingInput, moveDir, currentVelocity} = input;

    // Actions to return
    let applyPhysicsJump = false;
    let physicsJumpVelocity = 0;
    let soundTrigger = null;
    let jumpTransitionIdIncrement = false;

    if (currentlyGrounded) {
        // ===== GROUNDED LOGIC =====
        state.jumpCount = 0; // Reset jump count on grounded

        // Check for landing: coming from air/doublejump, moving down, very close to ground
        if ((state.phase === "air" || state.phase === "doublejump") && currentVelocity.y <= 0.1 && veryCloseToGround) {
            state.phase = "land";
            state.jumpTimer = getLandDuration(animConfig);
            soundTrigger = "land";
        }

        if (state.phase === "land" || state.phase === "none") {
            // Check for jump input: pressing jump, not moving up fast, animConfig exists
            if (jumpingInput && Math.abs(currentVelocity.y) < 2.0 && animConfig) {
                const isSprint = !walkingInput;

                state.phase = "launch";
                state.jumpTimer = getLaunchDuration(animConfig, isSprint);
                state.physicsJumpTriggered = false;
                jumpTransitionIdIncrement = true;
                soundTrigger = "launch";

                // Lock animation state for this jump
                state.jumpLock = {sprint: isSprint, dir: moveDir};
            } else if (state.phase === "land") {
                // Land phase countdown
                state.jumpTimer -= delta;
                if (
                    state.jumpTimer <= 0 ||
                    ((currentVelocity.x !== 0 || currentVelocity.z !== 0) && currentlyGrounded)
                ) {
                    state.phase = "none";
                }
            }
        }

        if (state.phase === "launch") {
            // Launch phase countdown
            state.jumpTimer -= delta;
            const isSprint = state.jumpLock.sprint;

            // DYNAMIC LIFTOFF: Trigger physics jump at frame 6 (0.2s) regardless of total launch frames
            const triggerTime = getLiftoffTriggerTime(animConfig, isSprint);
            if (!state.physicsJumpTriggered && state.jumpTimer <= triggerTime) {
                applyPhysicsJump = true;
                physicsJumpVelocity = getPhysicsJumpVelocity(true); // 38
                state.physicsJumpTriggered = true;
            }

            if (state.jumpTimer <= 0) {
                state.phase = "air";
            }
        }
    } else {
        // ===== AIRBORNE LOGIC =====
        // If we were in land/none, transition to air
        if (state.phase === "none" || state.phase === "land") {
            state.phase = "air";
        }

        // DOUBLE JUMP LOGIC: Rising-edge detection + jump count check
        const canDoubleJump =
            (state.phase === "air" || state.phase === "launch" || state.phase === "doublejump") &&
            jumpingInput &&
            !state.prevJumpingInput && // Rising edge!
            state.jumpCount < maxJumps - 1;

        if (canDoubleJump) {
            applyPhysicsJump = true;
            physicsJumpVelocity = getDoubleJumpVelocity(); // 35
            state.jumpCount += 1;
            state.phase = "doublejump";

            const isBack = state.jumpLock.dir === "bac";
            state.jumpTimer = getDoubleJumpDuration(animConfig, isBack);
            jumpTransitionIdIncrement = true;
            soundTrigger = "jump"; // Double jump sound
        }

        if (state.phase === "doublejump") {
            state.jumpTimer -= delta;
            if (state.jumpTimer <= 0) {
                state.phase = "air";
            }
        }

        if (state.phase === "launch") {
            // Launch phase while airborne (fell off ledge mid-launch)
            state.jumpTimer -= delta;
            const isSprint = state.jumpLock.sprint;

            // Dynamic liftoff even if we fell off a ledge mid-launch
            const triggerTime = getLiftoffTriggerTime(animConfig, isSprint);
            if (!state.physicsJumpTriggered && state.jumpTimer <= triggerTime) {
                applyPhysicsJump = true;
                physicsJumpVelocity = getPhysicsJumpVelocity(false); // 30 (air)
                state.physicsJumpTriggered = true;
            }

            if (state.jumpTimer <= 0) {
                state.phase = "air";
            }
        }
    }

    // Update prevJumpingInput for next frame
    state.prevJumpingInput = jumpingInput;

    return {
        // Actions for this frame (state is mutated in place)
        applyPhysicsJump,
        physicsJumpVelocity,
        soundTrigger,
        jumpTransitionIdIncrement,
    };
}

/**
 * Create initial jump state
 */
export function createInitialJumpState() {
    return {
        phase: "none",
        jumpCount: 0,
        jumpTimer: 0,
        physicsJumpTriggered: false,
        jumpLock: {sprint: false, dir: "for"},
        prevJumpingInput: false,
    };
}

/**
 * Reset jump state (e.g., on respawn/teleport)
 */
export function resetJumpState(state) {
    state.phase = "none";
    state.jumpCount = 0;
    state.jumpTimer = 0;
    state.physicsJumpTriggered = false;
    state.jumpLock = {sprint: false, dir: "for"};
    state.prevJumpingInput = false;
}
