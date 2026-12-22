/**
 * AnimationState — Pure hSpeed → walk/run/idle mapping.
 * No React, no Three.js, no Rapier — only plain JS objects and math.
 * Used by PlayerController for velocity-based animation state.
 */

const ACTUAL_MOVE_THRESHOLD = 0.5; // m/s — below this, no walk/run animation

/**
 * Compute animation state from velocity and movement conditions.
 * @param {Object} params
 * @param {number} params.hSpeed - Horizontal speed (m/s)
 * @param {boolean} params.currentlyGrounded - Whether player is grounded
 * @param {string} params.jumpPhase - Current jump phase ("none", "launch", "air", "doublejump", "land")
 * @param {number} params.walkSpeed - Walk speed threshold reference
 * @param {number} params.rotationY - Character rotation Y (radians)
 * @param {Object} params.velocity - {x, z} current velocity
 * @param {string} params.moveDir - Fallback move direction when stationary
 * @returns {{isMoving: boolean, isWalking: boolean, travelDir: string}}
 */
export function computeAnimationState({
    hSpeed,
    currentlyGrounded,
    jumpPhase,
    walkSpeed = 4,
    rotationY = 0,
    velocity = {x: 0, z: 0},
    moveDir = "for",
} = {}) {
    const safeHSpeed = Number.isFinite(hSpeed) ? hSpeed : 0;
    const safeVX = Number.isFinite(velocity?.x) ? velocity.x : 0;
    const safeVZ = Number.isFinite(velocity?.z) ? velocity.z : 0;

    const WALK_SPEED_THRESHOLD = walkSpeed * 0.6;

    const actualMoving =
        safeHSpeed > ACTUAL_MOVE_THRESHOLD &&
        currentlyGrounded === true &&
        jumpPhase === "none";
    const actualWalking = actualMoving && safeHSpeed < WALK_SPEED_THRESHOLD;

    let travelDir = moveDir;
    if (safeHSpeed > 0.1) {
        const charForwardX = -Math.sin(rotationY);
        const charForwardZ = -Math.cos(rotationY);
        const velDotForward = safeVX * charForwardX + safeVZ * charForwardZ;
        travelDir = velDotForward >= 0 ? "for" : "bac";
    }

    return {
        isMoving: actualMoving,
        isWalking: actualWalking,
        travelDir,
    };
}
