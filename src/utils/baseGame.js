/**
 * BaseGame — shared physics logic between client and server.
 * Re-exports from characterControl.js (single source of truth).
 * Imported by both PlayerController.jsx (client) and physics-worker.mjs (server).
 */
export {
    PLAYER_BASELINE,
    getWalkSpeed,
    getSprintSpeed,
    getDashSpeed,
    getSlideSpeed,
    getSpeed,
    getJumpVelocity,
    getAirJumpVelocity,
    computeVelocity,
    isGrounded,
    getGroundedState,
    getGroundY,
    applyJump,
    applyDash,
    applySlide,
    applyKnockback,
    resolveImpact,
} from "../shared/characterControl.js";