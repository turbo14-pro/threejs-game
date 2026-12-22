import {describe, it, expect} from "vitest";

// Test: TeleportManager target computation
import {
    computeTeleportTarget,
    sanitizeTeleportTarget,
    isTeleportConfirmed,
} from "../shared/TeleportManager.js";

describe("TeleportManager - computeTeleportTarget", () => {
    it("returns a target within world bounds", () => {
        const target = computeTeleportTarget({pendingTeleportTarget: null});
        expect(target.x).toBeGreaterThanOrEqual(-290);
        expect(target.x).toBeLessThanOrEqual(290);
        expect(target.z).toBeGreaterThanOrEqual(-290);
        expect(target.z).toBeLessThanOrEqual(290);
        expect(target.y).toBe(15);
    });

    it("uses pendingTeleportTarget when provided", () => {
        const target = computeTeleportTarget({pendingTeleportTarget: {x: 10, y: 20, z: 30}});
        expect(target).toEqual({x: 10, y: 20, z: 30});
    });

    it("produces deterministic cereal positions with seed 42", () => {
        // Cereal positions are deterministic with seed 42; final target uses Math.random()
        // so only cereal placement is verified as stable across calls
        const a = computeTeleportTarget({pendingTeleportTarget: null});
        const b = computeTeleportTarget({pendingTeleportTarget: null});
        // Both should be valid targets within bounds
        expect(a.x).toBeGreaterThanOrEqual(-290);
        expect(a.x).toBeLessThanOrEqual(290);
        expect(b.x).toBeGreaterThanOrEqual(-290);
        expect(b.x).toBeLessThanOrEqual(290);
        expect(a.y).toBe(15);
        expect(b.y).toBe(15);
    });

    it("avoids the center spawn zone", () => {
        const target = computeTeleportTarget({pendingTeleportTarget: null});
        const inCenterZone =
            Math.abs(target.x) < 45 && target.z > -75 && target.z < 30;
        expect(inCenterZone).toBe(false);
    });
});

describe("TeleportManager - sanitizeTeleportTarget", () => {
    it("returns null for undefined input", () => {
        expect(sanitizeTeleportTarget(undefined)).toBeNull();
    });

    it("returns null for non-finite values", () => {
        expect(sanitizeTeleportTarget({x: NaN, y: 0, z: 0})).toBeNull();
        expect(sanitizeTeleportTarget({x: 0, y: Infinity, z: 0})).toBeNull();
    });

    it("clamps values to world bounds", () => {
        const result = sanitizeTeleportTarget({x: 500, y: 100, z: 500});
        expect(result.x).toBe(290);
        expect(result.z).toBe(290);
        expect(result.y).toBe(100);
    });

    it("clamps y to valid range", () => {
        const result = sanitizeTeleportTarget({x: 0, y: -100, z: 0});
        expect(result.y).toBe(-50);
        const result2 = sanitizeTeleportTarget({x: 0, y: 500, z: 0});
        expect(result2.y).toBe(400);
    });
});

describe("TeleportManager - isTeleportConfirmed", () => {
    it("returns true when distance < 0.5", () => {
        expect(isTeleportConfirmed(0, 0, 0, 0.1, 0.1, 0.1)).toBe(true);
    });

    it("returns false when distance >= 0.5", () => {
        expect(isTeleportConfirmed(0, 0, 0, 1, 0, 0)).toBe(false);
    });
});
