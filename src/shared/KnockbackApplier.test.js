import {describe, it, expect} from "vitest";

// Test: KnockbackApplier force computation
import {computeKnockback} from "../shared/KnockbackApplier.js";

describe("KnockbackApplier - computeKnockback", () => {
    it("computes horizontal push and vertical pop", () => {
        const result = computeKnockback({x: 1, z: 0}, 170);
        expect(result.vx).toBe(170);
        expect(result.vz).toBe(0);
        // normalizedForce = min(1, 170/250) = 0.68; vy = 55 * 0.68 = 37.4
        expect(result.vy).toBeCloseTo(37.4, 1);
    });

    it("clamps normalizedForce to 1", () => {
        const result = computeKnockback({x: 1, z: 0}, 500);
        // normalizedForce = min(1, 500/250) = 1; vy = 55 * 1 = 55
        expect(result.vy).toBe(55);
    });

    it("handles zero force", () => {
        const result = computeKnockback({x: 0, z: 0}, 0);
        expect(result.vx).toBe(0);
        expect(result.vz).toBe(0);
        expect(result.vy).toBe(0);
    });

    it("returns duration", () => {
        const result = computeKnockback({x: 1, z: 0}, 170);
        expect(result.duration).toBe(0.55);
    });

    it("handles negative direction", () => {
        const result = computeKnockback({x: -1, z: 0}, 100);
        expect(result.vx).toBe(-100);
        expect(result.vz).toBe(0);
    });
});
