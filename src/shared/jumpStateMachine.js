/**
 * Jump State Machine — Pure, shared implementation extracted from PlayerController.jsx
 * Used by client (PlayerController), server (botAI), and tests.
 * No React, no Three.js, no Rapier — only plain JS objects and math.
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
    const frames = config?.launchFrames || 10;
    return frames / (30 * 1.6); // 30fps * 1.6 speed = 48 frames/sec
}

/**
 * Calculate land duration in seconds from animConfig
 */
function getLandDuration(animConfig) {
    const landFrames = animConfig?.jump?.landFrames || 10;
    return landFrames / (30 * 1.6);
}

/**
 * Calculate dynamic liftoff trigger time (frame 6 = 0.2s snappy feedback)
 */
function getLiftoffTriggerTime(animConfig, isSprint) {
    const config = getLaunchConfig(animConfig, isSprint);
    const liftoffFrame = config?.liftoffFrame || 6;
    return liftoffFrame / (30 * 1.6);
}

/**
 * Calculate double-jump duration from animConfig
 * Doublejump animations play at normal speed (30fps), not 1.6x like jump launch/land
 */
function getDoubleJumpDuration(animConfig, isBack) {
    const config = isBack ? animConfig?.doublejump_back : animConfig?.doublejump;
    const frames = config?.frames || 10;
    return frames / 30; // 30fps, not 48fps (1.6x) - doublejump plays at normal speed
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
 * Mutates `state` in place and returns actions for the caller to execute.
 * 
 * @param {Object} state - Mutable jump state object
 * @param {Object} input - Frame input
 * @param {Object} config - Configuration
 * @returns {Object} Actions to execute this frame
 */
export function stepJumpState(state, input, config) {
    const {animConfig, powerUp} = config;

    // Destructure input
    const {
        delta,
        currentlyGrounded,
        veryCloseToGround,
        jumpingInput,
        walkingInput,
        moveDir,
        currentVelocity,
    } = input;

    // Actions to return
    const actions = {
        applyPhysicsJump: false,
        physicsJumpVelocity: 0,
        soundTrigger: null,
        jumpTransitionIdIncrement: 0,
    };

    // Check for landing: coming from air/doublejump, moving down, very close to ground
    // This runs regardless of currentlyGrounded so we can detect landing the frame before glue sensor hits
    if (
        (state.phase === "air" || state.phase === "doublejump") &&
        currentVelocity.y <= 0.1 &&
        veryCloseToGround
    ) {
        state.phase = "land";
        state.jumpTimer = getLandDuration(animConfig);
        actions.soundTrigger = "land";
        actions.jumpTransitionIdIncrement = 1;
    }

    if (currentlyGrounded) {
        state.jumpCount = 0;
        state.jumpLock = null;
    }

    if (state.phase === "land" || state.phase === "none") {
        state.jumpTimer -= delta;

        // Transition from land to none when timer expires
        if (state.phase === "land" && state.jumpTimer <= 0) {
            state.phase = "none";
            state.jumpTimer = 0;
        }

        // Rising-edge jump input detection (use prevJumpingInput from PREVIOUS frame)
        // Only allow jump if grounded (or very close to ground for coyote time)
        const canJump = currentlyGrounded || veryCloseToGround;
        const jumpPressed = jumpingInput && !state.prevJumpingInput && canJump;
        if (jumpPressed) {
            state.phase = "launch";
            const isSprint = !walkingInput;
            state.jumpTimer = getLaunchDuration(animConfig, isSprint);
            state.liftoffTriggered = false;
            state.liftoffTime = getLiftoffTriggerTime(animConfig, isSprint);
            state.jumpLock = {sprint: isSprint, dir: moveDir};
            state.jumpCount = 1;
            actions.soundTrigger = "launch";
            actions.jumpTransitionIdIncrement = 1;
        }
    }

    // Update prevJumpingInput for next frame (AFTER rising-edge check)
    if (currentlyGrounded) {
        state.prevJumpingInput = jumpingInput;
    }

    if (state.phase === "launch") {
        state.jumpTimer -= delta;

        // DYNAMIC LIFTOFF: Trigger physics jump at frame 6 (0.2s) regardless of total launch frames
        if (!state.liftoffTriggered && state.jumpTimer <= state.liftoffTime) {
            state.liftoffTriggered = true;
            actions.applyPhysicsJump = true;
            actions.physicsJumpVelocity = getPhysicsJumpVelocity(true);
        }

        if (state.jumpTimer <= 0) {
            state.phase = "air";
            state.jumpTimer = 0;
        }
    }

    // DOUBLE JUMP LOGIC: Rising-edge detection + jump count check
    if (state.phase === "air" && !currentlyGrounded) {
        const maxJumps = computeMaxJumps(powerUp);
        const canDoubleJump = jumpingInput && !state.prevJumpingInput && state.jumpCount < maxJumps;

        if (canDoubleJump) {
            state.phase = "doublejump";
            const isBack = state.jumpLock.dir === "bac";
            state.jumpTimer = getDoubleJumpDuration(animConfig, isBack);
            state.jumpCount++;
            actions.applyPhysicsJump = true;
            actions.physicsJumpVelocity = getDoubleJumpVelocity();
            actions.soundTrigger = "launch";
            actions.jumpTransitionIdIncrement = 1;
        }
    }

    if (state.phase === "doublejump") {
        state.jumpTimer -= delta;
        if (state.jumpTimer <= 0) {
            state.phase = "air";
            state.jumpTimer = 0;
        }
    }

    // Update prevJumpingInput for next frame (when not grounded)
    if (!currentlyGrounded) {
        state.prevJumpingInput = jumpingInput;
    }

    return {
        ...actions,
        jumpPhase: state.phase,
        jumpCount: state.jumpCount,
        jumpLock: state.jumpLock,
    };
}

/**
 * Create initial jump state
 */
export function createInitialJumpState() {
    return {
        phase: "none",
        jumpTimer: 0,
        jumpCount: 0,
        jumpLock: null,
        prevJumpingInput: false,
        liftoffTriggered: false,
        liftoffTime: 0,
    };
}

/**
 * Reset jump state (e.g., on respawn/teleport)
 */
export function resetJumpState(state) {
    state.phase = "none";
    state.jumpTimer = 0;
    state.jumpCount = 0;
    state.jumpLock = null;
    state.prevJumpingInput = false;
    state.liftoffTriggered = false;
    state.liftoffTime = 0;
}