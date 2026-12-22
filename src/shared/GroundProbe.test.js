import {describe, it, expect} from "vitest";

// Test: GroundProbe ground detection
import {probeGround} from "../shared/GroundProbe.js";

describe("GroundProbe - probeGround", () => {
    // Mock castShape that returns a hit (grounded)
    const mockCastShapeHit = () => ({x: 0, y: 0, z: 0});
    // Mock castShape that returns null (not grounded)
    const mockCastShapeMiss = () => null;

    it("returns grounded=true when glue hit detected", () => {
        const result = probeGround(
            {x: 0, y: 2.5, z: 0},
            mockCastShapeHit,
            mockCastShapeHit
        );
        expect(result.currentlyGrounded).toBe(true);
        expect(result.veryCloseToGround).toBe(true);
    });

    it("returns grounded=false when no hit detected", () => {
        const result = probeGround(
            {x: 0, y: 10, z: 0},
            mockCastShapeMiss,
            mockCastShapeMiss
        );
        expect(result.currentlyGrounded).toBe(false);
        expect(result.veryCloseToGround).toBe(false);
    });

    it("returns grounded=false when position is null", () => {
        const result = probeGround(null, mockCastShapeHit, mockCastShapeHit);
        expect(result.currentlyGrounded).toBe(false);
        expect(result.veryCloseToGround).toBe(false);
    });

    it("returns grounded=false when position has NaN", () => {
        const result = probeGround({x: NaN, y: 2.5, z: 0}, mockCastShapeHit, mockCastShapeHit);
        expect(result.currentlyGrounded).toBe(false);
        expect(result.veryCloseToGround).toBe(false);
    });

    it("calls castShape with correct parameters", () => {
        const calls = [];
        const castShape = (...args) => {
            calls.push(args);
            return null;
        };
        const shape = {};
        probeGround({x: 1, y: 2.5, z: 3}, castShape, shape, undefined);
        expect(calls.length).toBe(2);
        // First call: glue sensor (distance 2.5)
        expect(calls[0][0]).toEqual({x: 1, y: 2.5, z: 3});
        expect(calls[0][5]).toBe(2.5);
        // Second call: impact sensor (distance 3.0)
        expect(calls[1][0]).toEqual({x: 1, y: 2.5, z: 3});
        expect(calls[1][5]).toBe(3.0);
    });
});
