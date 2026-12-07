import {describe, it, expect} from "vitest";
import {computeBotSteering, computeEdgeAvoidance} from "./botSteering.js";

// Worker convention: for camRot θ the forward direction is (-sin θ, -cos θ).
function forward(camRot) {
    return {x: -Math.sin(camRot), z: -Math.cos(camRot)};
}

function approach(botPos, targetPos) {
    const {camRot} = computeBotSteering({botPos, targetPos, camRot: 0});
    return forward(camRot);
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
        const {camRot} = computeBotSteering({botPos: {x: -265, y: 2.5, z: 0}, targetPos: null, camRot: 0});
        expect(forward(camRot).x).toBeGreaterThan(0.9);
    });

    it("bot near front edge (z=-265) turns toward +Z", () => {
        const {camRot} = computeBotSteering({botPos: {x: 0, y: 2.5, z: -265}, targetPos: null, camRot: 0});
        expect(forward(camRot).z).toBeGreaterThan(0.9);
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
        const {camRot, input} = computeBotSteering({
            botPos: {x: -265, y: 2.5, z: 0},
            targetPos: {x: -265, y: 2.5, z: 10},
            camRot: 0,
        });
        const f = forward(camRot);
        expect(Number.isFinite(camRot)).toBe(true);
        expect(f.x).toBeGreaterThan(0); // inward (away from left edge)
        expect(f.z).toBeGreaterThan(0); // still approaching the target
        expect(input.w).toBe(true);
    });
});
