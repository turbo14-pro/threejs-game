import {describe, it, expect} from "vitest";
import {usePlayerMovement} from "./usePlayerMovement.js";

describe("usePlayerMovement", () => {
    it("returns zero velocity when no input", () => {
        const result = usePlayerMovement({
            keys: {},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        expect(result.moveX).toBe(0);
        expect(result.moveZ).toBe(0);
    });

    it("returns zero velocity when dashing", () => {
        const result = usePlayerMovement({
            keys: {forward: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: true,
            menuOpen: false,
        });
        expect(result.moveX).toBe(0);
        expect(result.moveZ).toBe(0);
    });

    it("returns zero velocity when menu open", () => {
        const result = usePlayerMovement({
            keys: {forward: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: true,
        });
        expect(result.moveX).toBe(0);
        expect(result.moveZ).toBe(0);
    });
});