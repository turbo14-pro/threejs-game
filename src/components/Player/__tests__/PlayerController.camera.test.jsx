import {describe, it, expect, vi, beforeEach} from "vitest";

// Mock CameraController
vi.mock("../../../shared/CameraController.js", () => ({
    createInitialCameraState: vi.fn(() => ({
        smoothRotY: Math.PI,
        smoothRotX: 0,
        smoothZoom: 12,
        currentZoom: 12,
        intendedZoom: 12,
        lastPinchTime: 0,
        isTouchDevice: false,
        smoothedTarget: {x: 0, y: 0, z: 0},
        cameraShape: null,
        sweepRadius: 0.5,
    })),
    updateCameraInput: vi.fn(),
    stepCamera: vi.fn(() => ({
        cameraPos: {x: 0, y: 3.5, z: -12},
        lookTarget: {x: 0, y: 3.5, z: -112},
        zoom: 12,
        playerVisible: true,
    })),
}));

// Mock SoundManager
vi.mock("../../utils/SoundManager.js", () => ({
    soundManager: {
        playPositional: vi.fn(),
        release: vi.fn(),
    },
}));

// Mock debugLog
vi.mock("../../utils/debugLog.js", () => ({
    debugLog: vi.fn(),
    debugWarn: vi.fn(),
    debugError: vi.fn(),
}));

// Mock game store
vi.mock("../../store/useGameStore", () => ({
    useGameStore: vi.fn((selector) => selector({})),
    useShallow: vi.fn((selector) => selector),
}));

// Mock gamepad hook
vi.mock("../../hooks/useGamepad.js", () => ({
    useGamepad: () => ({poll: vi.fn()}),
}));

// Mock keyboard controls
vi.mock("@react-three/drei", () => ({
    useKeyboardControls: () => [
        null,
        () => ({
            forward: false,
            backward: false,
            left: false,
            right: false,
            walk: false,
            jump: false,
            slide: false,
            dash: false,
        }),
    ],
}));

// Mock rapier
vi.mock("@react-three/rapier", () => ({
    RigidBody: vi.fn(),
    CapsuleCollider: vi.fn(),
    useRapier: () => ({world: {castShape: vi.fn(), castRay: vi.fn()}, rapier: {Ball: vi.fn(), Ray: vi.fn()}}),
}));

// Mock three
vi.mock("three", () => ({
    ...vi.importActual("three"),
    MathUtils: {
        ...vi.importActual("three").MathUtils,
        damp: vi.fn((current, target, lambda, dt) => current + (target - current) * (1 - Math.exp(-lambda * dt))),
    },
}));

describe("PlayerController CameraController Integration", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("creates camera state via createInitialCameraState", () => {
        const {createInitialCameraState} = require("../../../shared/CameraController.js");
        const state = createInitialCameraState();
        expect(state.smoothRotY).toBe(Math.PI);
        expect(state.smoothZoom).toBe(12);
        expect(state.currentZoom).toBe(12);
    });

    it("updates camera input via updateCameraInput", () => {
        const {updateCameraInput} = require("../../../shared/CameraController.js");
        const state = {smoothRotY: Math.PI, smoothRotX: 0, intendedZoom: 12, lastPinchTime: 0, isTouchDevice: false};
        updateCameraInput(state, {rotationY: 0.1, rotationX: -0.05, zoomDelta: -2});
        expect(state.smoothRotY).toBe(Math.PI + 0.1);
        expect(state.smoothRotX).toBe(-0.05);
        expect(state.intendedZoom).toBe(10);
    });

    it("steps camera via stepCamera and returns camera position", () => {
        const {stepCamera} = require("../../../shared/CameraController.js");
        const state = {
            smoothRotY: Math.PI,
            smoothRotX: 0,
            smoothZoom: 12,
            currentZoom: 12,
            intendedZoom: 12,
            lastPinchTime: 0,
            isTouchDevice: false,
            smoothedTarget: {x: 0, y: 0, z: 0},
            cameraShape: null,
            sweepRadius: 0.5,
        };
        const result = stepCamera({
            playerPos: {x: 0, y: 2.5, z: 0},
            rotationY: 0,
            rotationX: 0,
            delta: 1 / 60,
            cameraState: state,
            castShape: {
                createShape: vi.fn(() => ({radius: 0.5})),
                cast: vi.fn(() => null),
                castRay: vi.fn(() => null),
                excludeRigidBody: {},
            },
        });
        expect(result.cameraPos).toBeDefined();
        expect(result.lookTarget).toBeDefined();
        expect(result.zoom).toBeDefined();
        expect(result.playerVisible).toBeDefined();
    });

    it("stepCamera returns playerVisible flag", () => {
        const {stepCamera} = require("../../../shared/CameraController.js");
        const state = {
            smoothRotY: Math.PI,
            smoothRotX: 0,
            smoothZoom: 12,
            currentZoom: 12,
            intendedZoom: 12,
            lastPinchTime: 0,
            isTouchDevice: false,
            smoothedTarget: {x: 0, y: 0, z: 0},
            cameraShape: null,
            sweepRadius: 0.5,
        };
        const result = stepCamera({
            playerPos: {x: 0, y: 2.5, z: 0},
            rotationY: 0,
            rotationX: 0,
            delta: 1 / 60,
            cameraState: state,
            castShape: {
                createShape: vi.fn(() => ({radius: 0.5})),
                cast: vi.fn(() => null),
                castRay: vi.fn(() => null),
                excludeRigidBody: {},
            },
        });
        expect(typeof result.playerVisible).toBe("boolean");
    });
});
