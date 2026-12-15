import {describe, it, expect} from "vitest";
import {computeBotSteering, computeEdgeAvoidance} from "./botSteering.js";

// Worker convention: for camRot θ the forward direction is (-sin θ, -cos θ).
// computeBotSteering returns rot (camera rotation).
function forward(camRot) {
    return {x: -Math.sin(camRot), z: -Math.cos(camRot)};
}

function approach(botPos, targetPos) {
    const {rot} = computeBotSteering({botPos, targetPos, rot: 0});
    return forward(rot);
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
        const {rot} = computeBotSteering({botPos: {x: -265, y: 2.5, z: 0}, targetPos: null, rot: 0});
        expect(forward(rot).x).toBeGreaterThan(0.9);
    });

    it("bot near front edge (z=-265) turns toward +Z", () => {
        const {rot} = computeBotSteering({botPos: {x: 0, y: 2.5, z: -265}, targetPos: null, rot: 0});
        expect(forward(rot).z).toBeGreaterThan(0.9);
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
        const {rot, input} = computeBotSteering({
            botPos: {x: -265, y: 2.5, z: 0},
            targetPos: {x: -265, y: 2.5, z: 10},
            rot: 0,
        });
        const f = forward(rot);
        expect(Number.isFinite(rot)).toBe(true);
        expect(f.x).toBeGreaterThan(0); // inward (away from left edge)
        expect(f.z).toBeGreaterThan(0); // still approaching the target
        expect(input.w).toBe(true);
    });
});

describe("computeBotSteering — returns rot and facingRot for bots", () => {
    it("returns 'rot' (camRot for physics) and 'facingRot' (model alignment)", () => {
        const result = computeBotSteering({
            botPos: {x: 0, y: 2.5, z: 0},
            targetPos: {x: 10, y: 2.5, z: 0},
            rot: 0,
        });

        // Should have rot field (camRot for physics worker)
        expect(result).toHaveProperty("rot");
        expect(typeof result.rot).toBe("number");

        // Should have facingRot field (world movement direction for model alignment)
        expect(result).toHaveProperty("facingRot");
        expect(typeof result.facingRot).toBe("number");

        // Should NOT have camRot (old naming)
        expect(result).not.toHaveProperty("camRot");
    });

    it("rot equals camRot (camera rotation for physics worker)", () => {
        const result = computeBotSteering({
            botPos: {x: 0, y: 2.5, z: 0},
            targetPos: {x: 10, y: 2.5, z: 0}, // Target at +X
            rot: 0,
        });

        // Movement toward +X means camRot should be -PI/2 (camera rotation)
        // camRot = atan2(-dx, -dz) = atan2(-10, 0) = -PI/2
        expect(result.rot).toBeCloseTo(-Math.PI / 2, 3);
    });

    it("facingRot equals world movement direction (for model alignment)", () => {
        const result = computeBotSteering({
            botPos: {x: 0, y: 2.5, z: 0},
            targetPos: {x: 10, y: 2.5, z: 0}, // Target at +X
            rot: 0,
        });

        // facingRot should be the world movement direction (atan2(dx, dz))
        // For target at +X: atan2(10, 0) = PI/2
        expect(result.facingRot).toBeCloseTo(Math.PI / 2, 3);
    });
});
