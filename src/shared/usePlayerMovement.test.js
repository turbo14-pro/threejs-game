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

    it("computes velocity from keyboard input (W forward)", () => {
        const result = usePlayerMovement({
            keys: {forward: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        // At rotationY=0, forward = negative Z
        expect(result.moveX).toBe(0);
        expect(result.moveZ).toBeLessThan(0); // negative Z = forward
    });

    it("computes velocity from keyboard input (S backward)", () => {
        const result = usePlayerMovement({
            keys: {backward: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        // At rotationY=0, backward = positive Z
        expect(result.moveX).toBe(0);
        expect(result.moveZ).toBeGreaterThan(0); // positive Z = backward
    });

    it("computes velocity from keyboard input (A left)", () => {
        const result = usePlayerMovement({
            keys: {left: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        // At rotationY=0, left = negative X
        expect(result.moveX).toBeLessThan(0); // negative X = left
        expect(result.moveZ).toBe(0);
    });

    it("computes velocity from keyboard input (D right)", () => {
        const result = usePlayerMovement({
            keys: {right: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        // At rotationY=0, right = positive X
        expect(result.moveX).toBeGreaterThan(0); // positive X = right
        expect(result.moveZ).toBe(0);
    });

    it("computes velocity from gamepad input", () => {
        const result = usePlayerMovement({
            keys: {},
            mobileInput: {x: 0, y: 0},
            gamepad: {axes: {lx: 1, ly: 0}, buttons: []},
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        // Gamepad lx=1 (right) at rotationY=0 = positive X
        expect(result.moveX).toBeGreaterThan(0);
        expect(result.moveZ).toBe(0);
    });

    it("computes velocity from mobile input", () => {
        const result = usePlayerMovement({
            keys: {},
            mobileInput: {x: 0, y: -1}, // y negative = forward
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        // Mobile y=-1 (forward) at rotationY=0 = negative Z
        expect(result.moveX).toBe(0);
        expect(result.moveZ).toBeLessThan(0);
    });

    it("returns walkingInput=true when walk key pressed", () => {
        const result = usePlayerMovement({
            keys: {forward: true, walk: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        expect(result.walkingInput).toBe(true);
    });

    it("returns walkingInput=true when gamepad button 6 pressed", () => {
        const result = usePlayerMovement({
            keys: {forward: true},
            mobileInput: {x: 0, y: 0},
            gamepad: {axes: {lx: 0, ly: 0}, buttons: [{pressed: false}, {pressed: false}, {pressed: false}, {pressed: false}, {pressed: false}, {pressed: false}, {pressed: true}]},
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        expect(result.walkingInput).toBe(true);
    });

    it("returns jumpingInput when jump key pressed", () => {
        const result = usePlayerMovement({
            keys: {jump: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        expect(result.jumpingInput).toBe(true);
    });

    it("returns slidingInput when slide key pressed", () => {
        const result = usePlayerMovement({
            keys: {slide: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        expect(result.slidingInput).toBe(true);
    });

    it("returns dashInput when dash key pressed", () => {
        const result = usePlayerMovement({
            keys: {dash: true},
            mobileInput: {x: 0, y: 0},
            gamepad: null,
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        expect(result.dashInput).toBe(true);
    });

    it("sanitizes NaN inputs", () => {
        const result = usePlayerMovement({
            keys: {forward: true},
            mobileInput: {x: NaN, y: Infinity},
            gamepad: {axes: {lx: NaN, ly: -Infinity}},
            rotationY: 0,
            walkingInput: false,
            isDashing: false,
            menuOpen: false,
        });
        expect(Number.isFinite(result.moveX)).toBe(true);
        expect(Number.isFinite(result.moveZ)).toBe(true);
    });
});