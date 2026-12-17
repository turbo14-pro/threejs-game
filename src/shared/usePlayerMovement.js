import {computeVelocity, getWalkSpeed, getSprintSpeed} from "./characterControl.js";

/**
 * usePlayerMovement - Pure hook for input aggregation + velocity computation
 * Extracts movement logic from PlayerController for testability and reuse.
 */
export function usePlayerMovement({
    keys = {},
    mobileInput = {x: 0, y: 0},
    gamepad = null,
    rotationY = 0,
    walkingInput = false,
    isDashing = false,
    menuOpen = false,
} = {}) {
    // Dash/menu gating - zero velocity
    if (isDashing || menuOpen) {
        return {
            moveX: 0,
            moveZ: 0,
            walkingInput: false,
            jumpingInput: false,
            slidingInput: false,
            dashInput: false,
        };
    }

    // Input sanitization
    const finite = (v) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
    };

    // Aggregate inputs
    // Note: mobileInputY is negated because computeVelocity does moveZ = s - w - mobileInputY
    // So mobileInput.y = -1 (forward) should give moveZ = -(-1) = 1, but we want forward = negative Z
    // Therefore we negate: mobileInputY: -finite(mobileInput.y)
    const moveInput = {
        w: keys.forward ? 1 : 0,
        a: keys.left ? 1 : 0,
        s: keys.backward ? 1 : 0,
        d: keys.right ? 1 : 0,
        mobileInputX: finite(mobileInput.x),
        mobileInputY: -finite(mobileInput.y), // Negate: y=-1 (forward) -> moveZ = -(-1) = 1, but we want negative Z
        gpAxesLx: gamepad ? finite(gamepad.axes?.lx) : 0,
        gpAxesLy: gamepad ? finite(gamepad.axes?.ly) : 0,
    };

    // walkingInput determined before speed (checks keys, mobile, gamepad)
    const walk = walkingInput || keys.walk || mobileInput.walk || (gamepad && gamepad.buttons?.[6]?.pressed);

    const speed = walk ? getWalkSpeed() : getSprintSpeed();
    const {vx: moveX, vz: moveZ} = computeVelocity(moveInput, rotationY, speed);

    // Jump/slide/dash inputs
    const jumpingInput = !!(keys.jump || mobileInput.jump || (gamepad && gamepad.buttons?.[2]?.pressed));
    const slidingInput = !!(keys.slide || mobileInput.slide || (gamepad && gamepad.buttons?.[7]?.pressed));
    const dashInput = !!(keys.dash || mobileInput.dash || (gamepad && gamepad.buttons?.[1]?.pressed));

    return {
        moveX,
        moveZ,
        walkingInput: walk,
        jumpingInput,
        slidingInput,
        dashInput,
    };
}