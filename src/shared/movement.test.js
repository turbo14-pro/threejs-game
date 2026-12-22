import {describe, it, expect} from "vitest";

// Test: computeVelocity(input, camRot, speed)
import {computeVelocity} from "../shared/movement.js";

describe("movement - computeVelocity", () => {
    it("computes velocity from WASD input and camera rotation", () => {
        const input = {w: true, a: false, s: false, d: false};
        const camRot = 0;
        const speed = 5;
        const result = computeVelocity(input, camRot, speed);
        // When camRot=0, w forward = (0, -5) in XZ
        expect(result).toMatchObject({vx: 0, vz: -5});
    });

    it("handles mixed input directions", () => {
        const input = {w: true, d: true};
        const camRot = Math.PI / 2; // 90 degrees
        const speed = 5;
        const result = computeVelocity(input, camRot, speed);
        // Result should be finite
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });

    it("returns zero velocity for no input", () => {
        const input = {w: false, a: false, s: false, d: false};
        const camRot = 0;
        const speed = 5;
        const result = computeVelocity(input, camRot, speed);
        expect(result).toMatchObject({vx: 0, vz: 0});
    });
});

// Test: isGrounded(pos, obstacles)
import {isGrounded} from "../shared/movement.js";

describe("movement - isGrounded", () => {
    it("returns true when pos.y <= 5.5", () => {
        expect(isGrounded({x: 0, y: 0, z: 0})).toBe(true);
    });

    it("returns true when pos.y is on platform (99-105.5)", () => {
        expect(isGrounded({x: 0, y: 100, z: 0})).toBe(true);
    });

    it("returns false when in air", () => {
        expect(isGrounded({x: 0, y: 10, z: 0})).toBe(false);
    });
});

// Test: getGroundY(pos, obstacles)
import {getGroundY} from "../shared/movement.js";

describe("movement - getGroundY", () => {
    it("returns 0 when pos.y <= 5.5", () => {
        expect(getGroundY({x: 0, y: 0, z: 0})).toBe(0);
    });

    it("returns 101 when pos.y is on platform", () => {
        expect(getGroundY({x: 0, y: 100, z: 0})).toBe(101);
    });

    it("returns -1 when in air", () => {
        expect(getGroundY({x: 0, y: 10, z: 0})).toBe(-1);
    });
});

// Test: speed getters
import {
    getWalkSpeed,
    getSprintSpeed,
    getDashSpeed,
    getSlideSpeed,
    getJumpVelocity,
    getAirJumpVelocity,
    getSpeed,
} from "../shared/movement.js";

describe("movement - speed getters", () => {
    it("getWalkSpeed returns PLAYER_BASELINE.movement.walkSpeed", () => {
        expect(getWalkSpeed()).toBe(4);
    });

    it("getSprintSpeed returns PLAYER_BASELINE.movement.sprintSpeed", () => {
        expect(getSprintSpeed()).toBe(35);
    });

    it("getDashSpeed returns PLAYER_BASELINE.dash.dashSpeed", () => {
        expect(getDashSpeed()).toBe(150);
    });

    it("getSlideSpeed returns PLAYER_BASELINE.movement.slideSpeed", () => {
        expect(getSlideSpeed()).toBe(40);
    });

    it("getJumpVelocity returns PLAYER_BASELINE.movement.jumpVelocity", () => {
        expect(getJumpVelocity()).toBe(38);
    });

    it("getAirJumpVelocity returns PLAYER_BASELINE.movement.airJumpVelocity", () => {
        expect(getAirJumpVelocity()).toBe(35);
    });

    it("getSpeed returns walk speed when walk=true", () => {
        expect(getSpeed(true)).toBe(4);
    });

    it("getSpeed returns sprint speed when walk=false", () => {
        expect(getSpeed(false)).toBe(35);
    });
});
