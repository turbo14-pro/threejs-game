import {createInitialJumpState, stepJumpState} from "./jumpStateMachine.js";
import {soundManager} from "../utils/SoundManager.js";

/**
 * useJumpController - Pure function for jump state machine integration
 * Extracts jump logic from PlayerController for testability and reuse.
 * State is passed in/out rather than using React hooks for testability.
 */
export function useJumpController(
    jumpState,
    {
        currentlyGrounded,
        veryCloseToGround,
        jumpingInput,
        walkingInput,
        moveDir,
        currentVelocity,
        animConfig,
        powerUp,
        delta,
    } = {}
) {
    // Initialize state if not provided
    if (!jumpState) {
        jumpState = createInitialJumpState();
    }

    // Prepare input for shared jump state machine
    const jumpInput = {
        delta,
        currentlyGrounded,
        veryCloseToGround,
        jumpingInput,
        walkingInput,
        moveDir,
        currentVelocity,
    };
    const jumpConfig = {
        animConfig,
        powerUp,
    };

    // Step the shared jump state machine (mutates jumpState in place)
    const jumpResult = stepJumpState(jumpState, jumpInput, jumpConfig);

    // Play sound if triggered
    if (jumpResult.soundTrigger) {
        soundManager.playPositional(jumpResult.soundTrigger, null, 1.0, 5, 1.0, 50, false);
    }

    return {
        applyPhysicsJump: jumpResult.applyPhysicsJump,
        physicsJumpVelocity: jumpResult.physicsJumpVelocity,
        soundTrigger: jumpResult.soundTrigger,
        jumpTransitionIdIncrement: jumpResult.jumpTransitionIdIncrement,
        jumpPhase: jumpState.phase,
        jumpCount: jumpState.jumpCount,
        jumpLock: jumpState.jumpLock,
        // Return updated state for caller to persist
        jumpState,
    };
}
