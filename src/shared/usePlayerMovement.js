/**
 * usePlayerMovement - Pure function for player input aggregation and movement state
 * Extracts input handling from PlayerController for testability and reuse.
 * State is passed in/out rather than using React hooks for testability.
 *
 * Returns the input object passed to computeVelocity in PlayerController,
 * plus auxiliary boolean flags for movement state.
 */
export function usePlayerMovement({keys, gamepad} = {}) {
    // Sanitize number values to prevent NaN propagation
    const finite = (v) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
    };

    // Extract keyboard inputs (matching PlayerController moveInput format)
    const moveInput = {
        w: finite(keys?.forward),
        a: finite(keys?.left),
        s: finite(keys?.backward),
        d: finite(keys?.right),
        mobileInputX: finite(keys?.mobileInputX),
        mobileInputY: finite(keys?.mobileInputY),
        gpAxesLx: finite(gamepad?.axes?.lx),
        gpAxesLy: finite(gamepad?.axes?.ly),
    };

    // Determine walk/sprint state
    const walkingInput = !!(finite(keys?.walk) || (gamepad && gamepad.buttons?.[6] && gamepad.buttons[6].pressed));

    // Determine jump input (rising edge would be handled by jump state machine)
    const jumpingInput = !!(finite(keys?.jump) || (gamepad && gamepad.buttons?.[2] && gamepad.buttons[2].pressed));

    // Determine slide input
    const slidingInput = !!(finite(keys?.slide) || (gamepad && gamepad.buttons?.[7] && gamepad.buttons[7].pressed));

    // Determine dash input
    const dashInput = !!(finite(keys?.dash) || (gamepad && gamepad.buttons?.[1] && gamepad.buttons[1].pressed));

    // Moving is true if there's significant horizontal input
    const moving = !!(
        Math.abs(finite(moveInput.w)) > 0.01 ||
        Math.abs(finite(moveInput.a)) > 0.01 ||
        Math.abs(finite(moveInput.s)) > 0.01 ||
        Math.abs(finite(moveInput.d)) > 0.01 ||
        Math.abs(finite(moveInput.gpAxesLx)) > 0.01 ||
        Math.abs(finite(moveInput.gpAxesLy)) > 0.01
    );

    return {
        moveInput,
        walkingInput,
        jumpingInput,
        slidingInput,
        dashInput,
        moving,
    };
}
