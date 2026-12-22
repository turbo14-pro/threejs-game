import {describe, it, expect} from "vitest";

// Test: AnimationState walk/run/idle mapping
import {computeAnimationState} from "../shared/AnimationState.js";

describe("AnimationState - computeAnimationState", () => {
    it("returns idle when hSpeed is below threshold", () => {
        const result = computeAnimationState({hSpeed: 0.1, currentlyGrounded: true, jumpPhase: "none"});
        expect(result.isMoving).toBe(false);
        expect(result.isWalking).toBe(false);
        expect(result.travelDir).toBe("for");
    });

    it("returns walking when hSpeed is above threshold but below walk threshold", () => {
        const result = computeAnimationState({
            hSpeed: 2.0,
            currentlyGrounded: true,
            jumpPhase: "none",
            walkSpeed: 4,
            rotationY: 0,
            velocity: {x: 0, z: 2},
            moveDir: "for",
        });
        expect(result.isMoving).toBe(true);
        expect(result.isWalking).toBe(true);
    });

    it("returns running when hSpeed is above walk threshold", () => {
        const result = computeAnimationState({
            hSpeed: 5.0,
            currentlyGrounded: true,
            jumpPhase: "none",
            walkSpeed: 4,
            rotationY: 0,
            velocity: {x: 0, z: 5},
            moveDir: "for",
        });
        expect(result.isMoving).toBe(true);
        expect(result.isWalking).toBe(false);
    });

    it("returns not moving when not grounded", () => {
        const result = computeAnimationState({
            hSpeed: 5.0,
            currentlyGrounded: false,
            jumpPhase: "air",
            walkSpeed: 4,
            rotationY: 0,
            velocity: {x: 0, z: 5},
            moveDir: "for",
        });
        expect(result.isMoving).toBe(false);
        expect(result.isWalking).toBe(false);
    });

    it("returns not moving during jump phase", () => {
        const result = computeAnimationState({
            hSpeed: 5.0,
            currentlyGrounded: true,
            jumpPhase: "launch",
            walkSpeed: 4,
            rotationY: 0,
            velocity: {x: 0, z: 5},
            moveDir: "for",
        });
        expect(result.isMoving).toBe(false);
        expect(result.isWalking).toBe(false);
    });

    it("computes travel direction from velocity", () => {
        const result = computeAnimationState({
            hSpeed: 2.0,
            currentlyGrounded: true,
            jumpPhase: "none",
            walkSpeed: 4,
            rotationY: 0,
            velocity: {x: 0, z: -2}, // moving forward (negative Z)
            moveDir: "for",
        });
        expect(result.travelDir).toBe("for");
    });

    it("handles NaN velocity", () => {
        const result = computeAnimationState({
            hSpeed: NaN,
            currentlyGrounded: true,
            jumpPhase: "none",
            walkSpeed: 4,
            rotationY: 0,
            velocity: {x: NaN, z: NaN},
            moveDir: "for",
        });
        expect(result.isMoving).toBe(false);
        expect(result.isWalking).toBe(false);
    });
});
