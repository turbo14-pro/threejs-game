import {describe, expect, test, vi} from "vitest";
import {createInitialCameraState, stepCamera, updateCameraInput} from "./CameraController.js";

describe("CameraController", () => {
    const createMockCastShape = (hitResult = null) => ({
        createShape: vi.fn(() => ({radius: 0.5})),
        cast: vi.fn(() => hitResult),
        castRay: vi.fn(() => null),
        excludeRigidBody: {},
    });

    const defaultParams = {
        playerPos: {x: 0, y: 2.5, z: 0},
        rotationY: 0,
        rotationX: 0,
        delta: 1 / 60,
        cameraState: createInitialCameraState(),
        castShape: createMockCastShape(),
        DEFAULT_ZOOM: 12,
    };

    test("createInitialCameraState returns valid state", () => {
        const state = createInitialCameraState();
        expect(state.smoothRotY).toBe(Math.PI);
        expect(state.smoothRotX).toBe(0);
        expect(state.smoothZoom).toBe(12);
        expect(state.currentZoom).toBe(12);
        expect(state.intendedZoom).toBe(12);
        expect(state.isTouchDevice).toBe(false);
    });

    test("updateCameraInput updates rotation and zoom", () => {
        const state = createInitialCameraState();
        updateCameraInput(state, {rotationY: 0.1, rotationX: -0.05, zoomDelta: -2});
        expect(state.smoothRotY).toBe(Math.PI + 0.1);
        expect(state.smoothRotX).toBe(-0.05);
        expect(state.intendedZoom).toBe(10);
    });

    test("updateCameraInput clamps pitch", () => {
        const state = createInitialCameraState();
        updateCameraInput(state, {rotationX: -2}); // Beyond -PI/3
        expect(state.smoothRotX).toBe(-Math.PI / 3);

        updateCameraInput(state, {rotationX: 2}); // Beyond PI/4
        expect(state.smoothRotX).toBe(Math.PI / 4);
    });

    test("updateCameraInput clamps zoom", () => {
        const state = createInitialCameraState();
        updateCameraInput(state, {zoomDelta: -20}); // Below 2
        expect(state.intendedZoom).toBe(2);

        updateCameraInput(state, {zoomDelta: 50}); // Above 25
        expect(state.intendedZoom).toBe(25);
    });

    test("stepCamera returns camera position and look target", () => {
        const result = stepCamera(defaultParams);
        expect(result.cameraPos).toBeDefined();
        expect(result.lookTarget).toBeDefined();
        expect(result.zoom).toBe(12);
        expect(result.playerVisible).toBe(true);
    });

    test("stepCamera rubber-bands zoom when collision detected", () => {
        const hitResult = {toi: 5}; // Hit at 5 units
        const params = {
            ...defaultParams,
            cameraState: createInitialCameraState(),
            castShape: createMockCastShape(hitResult),
        };

        const result = stepCamera(params);
        expect(result.zoom).toBeLessThan(12);
        expect(result.zoom).toBeGreaterThan(5);
    });

    test("stepCamera recovers zoom when path clear", () => {
        const state = createInitialCameraState();
        state.currentZoom = 5; // Previously collided

        const params = {
            ...defaultParams,
            cameraState: state,
            castShape: createMockCastShape(null), // No hit
        };

        const result = stepCamera(params);
        expect(result.zoom).toBeGreaterThan(5); // Recovers toward intendedZoom (12)
    });

    test("stepCamera hard clamps minimum distance", () => {
        const hitResult = {toi: 0.001}; // Very close hit
        const params = {
            ...defaultParams,
            cameraState: createInitialCameraState(),
            castShape: createMockCastShape(hitResult),
        };

        const result = stepCamera(params);
        expect(result.zoom).toBeGreaterThanOrEqual(0.1);
    });

    test("stepCamera applies shoulder offset to look target", () => {
        const result = stepCamera(defaultParams);
        // Look target should be offset from camera direction
        expect(result.lookTarget).toBeDefined();
        expect(result.lookTarget.x).not.toBe(0); // Should have X offset due to shoulder
    });

    test("stepCamera hides player when camera squished", () => {
        const state = createInitialCameraState();
        state.currentZoom = 1.0; // Below threshold
        state.intendedZoom = 1.0; // Keep intended low so it doesn't recover

        const params = {
            ...defaultParams,
            cameraState: state,
            castShape: createMockCastShape(null),
        };

        const result = stepCamera(params);
        expect(result.playerVisible).toBe(false);
    });

    test("stepCamera touch auto-return after 3s", () => {
        const state = createInitialCameraState();
        state.isTouchDevice = true;
        state.intendedZoom = 20;
        state.lastPinchTime = Date.now() - 4000; // 4 seconds ago

        const params = {
            ...defaultParams,
            cameraState: state,
            castShape: createMockCastShape(null),
        };

        const result = stepCamera(params);
        // Should drift back toward default (12)
        expect(result.zoom).toBeLessThan(20);
    });

    test("stepCamera handles NaN/Infinity gracefully", () => {
        const state = createInitialCameraState();
        state.currentZoom = NaN;

        const params = {
            ...defaultParams,
            cameraState: state,
            castShape: createMockCastShape(null),
        };

        const result = stepCamera(params);
        expect(result.zoom).toBe(12); // Reset to default
    });

    test("stepCamera ignores non-finite playerPos without poisoning state", () => {
        const state = createInitialCameraState();
        const cast = createMockCastShape(null);

        stepCamera({...defaultParams, cameraState: state, playerPos: {x: NaN, y: 0, z: 0}, castShape: cast});
        expect(Number.isFinite(state.smoothedTarget.x)).toBe(true);
        expect(Number.isFinite(state.smoothedTarget.y)).toBe(true);
        expect(Number.isFinite(state.smoothedTarget.z)).toBe(true);

        const recovered = stepCamera({
            ...defaultParams,
            cameraState: state,
            playerPos: {x: 5, y: 2, z: 5},
            castShape: cast,
        });
        expect(Number.isFinite(recovered.cameraPos.x)).toBe(true);
        expect(Number.isFinite(recovered.cameraPos.y)).toBe(true);
        expect(Number.isFinite(recovered.cameraPos.z)).toBe(true);
        expect(Number.isFinite(recovered.lookTarget.x)).toBe(true);
        expect(Number.isFinite(recovered.lookTarget.y)).toBe(true);
        expect(Number.isFinite(recovered.lookTarget.z)).toBe(true);
    });

    test("stepCamera returns a finite pose for Infinity playerPos", () => {
        const state = createInitialCameraState();
        const result = stepCamera({
            ...defaultParams,
            cameraState: state,
            playerPos: {x: Infinity, y: 0, z: 0},
            castShape: createMockCastShape(null),
        });
        expect(Number.isFinite(result.cameraPos.x)).toBe(true);
        expect(Number.isFinite(result.cameraPos.y)).toBe(true);
        expect(Number.isFinite(result.cameraPos.z)).toBe(true);
        expect(Number.isFinite(result.lookTarget.x)).toBe(true);
        expect(Number.isFinite(result.lookTarget.y)).toBe(true);
        expect(Number.isFinite(result.lookTarget.z)).toBe(true);
    });

    test("stepCamera recovers from a non-finite delta", () => {
        const state = createInitialCameraState();
        const cast = createMockCastShape(null);

        stepCamera({...defaultParams, cameraState: state, delta: NaN, castShape: cast});
        expect(Number.isFinite(state.smoothRotY)).toBe(true);
        expect(Number.isFinite(state.smoothRotX)).toBe(true);
        expect(Number.isFinite(state.smoothedTarget.x)).toBe(true);

        const recovered = stepCamera({...defaultParams, cameraState: state, delta: 1 / 60, castShape: cast});
        expect(Number.isFinite(recovered.cameraPos.x)).toBe(true);
        expect(Number.isFinite(recovered.lookTarget.z)).toBe(true);
    });

    test("stepCamera recovers a poisoned smoothedTarget", () => {
        const state = createInitialCameraState();
        state.smoothedTarget = {x: NaN, y: NaN, z: NaN};

        const result = stepCamera({
            ...defaultParams,
            cameraState: state,
            playerPos: {x: 3, y: 2, z: 4},
            castShape: createMockCastShape(null),
        });
        expect(Number.isFinite(state.smoothedTarget.x)).toBe(true);
        expect(Number.isFinite(result.cameraPos.x)).toBe(true);
        expect(Number.isFinite(result.lookTarget.z)).toBe(true);
    });

    test("updateCameraInput ignores non-finite rotation/zoom deltas", () => {
        const state = createInitialCameraState();
        updateCameraInput(state, {rotationY: NaN, rotationX: Infinity, zoomDelta: NaN, pinchDelta: NaN});
        expect(Number.isFinite(state.smoothRotY)).toBe(true);
        expect(Number.isFinite(state.smoothRotX)).toBe(true);
        expect(Number.isFinite(state.intendedZoom)).toBe(true);
    });

    test("stepCamera smooths rotation toward target", () => {
        const state = createInitialCameraState();
        state.smoothRotY = 0;

        const params = {
            ...defaultParams,
            rotationY: Math.PI, // Target rotation
            cameraState: state,
            castShape: createMockCastShape(null),
        };

        const result1 = stepCamera(params);
        expect(result1.cameraState.smoothRotY).toBeGreaterThan(0);
        expect(result1.cameraState.smoothRotY).toBeLessThan(Math.PI);

        // Verify the rotation moved toward target (not away)
        const distToTarget = Math.abs(Math.PI - result1.cameraState.smoothRotY);
        const initialDist = Math.abs(Math.PI - 0);
        expect(distToTarget).toBeLessThan(initialDist);
    });

    test("stepCamera smooths zoom over time", () => {
        const state = createInitialCameraState();
        state.intendedZoom = 20;
        state.currentZoom = 12;

        const params = {
            ...defaultParams,
            cameraState: state,
            castShape: createMockCastShape(null),
        };

        const result1 = stepCamera(params);
        expect(result1.zoom).toBeGreaterThan(12);
        expect(result1.zoom).toBeLessThan(20);

        // Second frame should get closer
        const result2 = stepCamera({...params, cameraState: result1.cameraState});
        expect(result2.zoom).toBeGreaterThan(result1.zoom);
    });
});
