import {describe, it, expect} from "vitest";
import {computeBotSteering, computeEdgeAvoidance} from "./botSteering.js";

// New convention: rotation IS the world movement direction (facingRot)
// forward(rotation) returns the world movement vector (sin, cos)
function forward(rotation) {
    return {x: Math.sin(rotation), z: Math.cos(rotation)};
}

function approach(botPos, targetPos) {
    const {rotation} = computeBotSteering({botPos, targetPos, rotation: 0});
    return forward(rotation);
}

describe("computeBotSteering — heading approaches target (no flee)", () => {
    const botPos = {x: 0, y: 2.5, z: 0};

    it("target at +Z moves +Z", () => {
        const f = approach(botPos, {x: 0, y: 2.5, z: 10});
        expect(f.x).toBeCloseTo(0, 5);
        expect(f.z).toBeCloseTo(1, 5);
    });

    it("target at -Z moves -Z", () => {
        const f = approach(botPos, {x: 0, y: 2.5, z: -10});
        expect(f.x).toBeCloseTo(0, 5);
        expect(f.z).toBeCloseTo(-1, 5);
    });

    it("target at +X moves +X", () => {
        const f = approach(botPos, {x: 10, y: 2.5, z: 0});
        expect(f.x).toBeCloseTo(1, 5);
        expect(f.z).toBeCloseTo(0, 5);
    });

    it("target at -X moves -X", () => {
        const f = approach(botPos, {x: -10, y: 2.5, z: 0});
        expect(f.x).toBeCloseTo(-1, 5);
        expect(f.z).toBeCloseTo(0, 5);
    });
});

describe("computeEdgeAvoidance — idle bots turn inward", () => {
    it("bot near left edge (x=-265) turns toward +X", () => {
        const {rotation} = computeBotSteering({botPos: {x: -265, y: 2.5, z: 0}, targetPos: null, rotation: 0});
        expect(forward(rotation).x).toBeGreaterThan(0.9);
    });

    it("bot near front edge (z=-265) turns toward +Z", () => {
        const {rotation} = computeBotSteering({botPos: {x: 0, y: 2.5, z: -265}, targetPos: null, rotation: 0});
        expect(forward(rotation).z).toBeGreaterThan(0.9);
    });

    it("reports zero avoidance strength near arena center", () => {
        const {avoidStrength} = computeEdgeAvoidance({x: 0, z: 0});
        expect(avoidStrength).toBe(0);
    });
});

describe("computeBotSteering — edge avoidance blends with a nearby target", () => {
    it("adds an inward +X component while still approaching a tangential target", () => {
        // Bot near the left edge, target directly ahead (+Z). Target alone has no X
        // component, so any +X forward motion proves the edge-avoidance blend.
        const {rotation, input} = computeBotSteering({
            botPos: {x: -265, y: 2.5, z: 0},
            targetPos: {x: -265, y: 2.5, z: 10},
            rotation: 0,
        });
        const f = forward(rotation);
        expect(Number.isFinite(rotation)).toBe(true);
        expect(f.x).toBeGreaterThan(0); // inward (away from left edge)
        expect(f.z).toBeGreaterThan(0); // still approaching the target
        expect(input.w).toBe(true);
    });
});

describe("computeBotSteering — single rotation field for bots", () => {
    it("returns single 'rotation' field instead of camRot/facingRot split", () => {
        const result = computeBotSteering({
            botPos: {x: 0, y: 2.5, z: 0},
            targetPos: {x: 10, y: 2.5, z: 0},
            rotation: 0,
        });
        
        // Should have single rotation field (movement direction)
        expect(result).toHaveProperty("rotation");
        expect(typeof result.rotation).toBe("number");
        
        // Should NOT have camRot/facingRot split for bots
        expect(result).not.toHaveProperty("camRot");
        expect(result).not.toHaveProperty("facingRot");
    });

    it("rotation equals facingRot (world movement direction)", () => {
        const result = computeBotSteering({
            botPos: {x: 0, y: 2.5, z: 0},
            targetPos: {x: 10, y: 2.5, z: 0}, // Target at +X
            rotation: 0,
        });
        
        // Movement toward +X means rotation should be PI/2 (world movement direction)
        // rotation = atan2(dx, dz) = atan2(10, 0) = PI/2
        expect(result.rotation).toBeCloseTo(Math.PI / 2, 3);
    });
});
