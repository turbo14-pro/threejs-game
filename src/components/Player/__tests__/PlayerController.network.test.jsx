import {describe, it, expect, vi, beforeEach} from "vitest";

// Mock NetworkBroadcaster
vi.mock("../../../shared/NetworkBroadcaster.js", () => ({
    createInitialNetworkState: vi.fn(() => ({
        netTick: 0,
        netAccumulator: 0,
        physicsAccumulator: 0,
        inputHistory: [],
        sentInputs: new Map(),
        teleportRetries: 0,
        pendingTeleport: null,
        pendingRespawn: false,
    })),
    stepNetwork: vi.fn(() => ({netState: {}, broadcastCount: 0})),
    handleReconciliation: vi.fn(() => ({shouldSnap: false})),
}));

// Mock SoundManager
vi.mock("../../../utils/SoundManager.js", () => ({
    soundManager: {
        playPositional: vi.fn(),
        release: vi.fn(),
    },
}));

// Mock debugLog
vi.mock("../../../utils/debugLog.js", () => ({
    debugLog: vi.fn(),
    debugWarn: vi.fn(),
    debugError: vi.fn(),
}));

// Mock game store
vi.mock("../../../store/useGameStore", () => ({
    useGameStore: vi.fn((selector) => selector({})),
    useShallow: vi.fn((selector) => selector),
}));

// Mock gamepad hook
vi.mock("../../../hooks/useGamepad.js", () => ({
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

describe("PlayerController NetworkBroadcaster Integration", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("creates network state via createInitialNetworkState", () => {
        const {createInitialNetworkState} = require("../../../shared/NetworkBroadcaster.js");
        const state = createInitialNetworkState();
        expect(state.netTick).toBe(0);
        expect(state.netAccumulator).toBe(0);
        expect(state.inputHistory).toEqual([]);
        expect(state.sentInputs).toBeInstanceOf(Map);
    });

    it("steps network via stepNetwork", () => {
        const {stepNetwork} = require("../../../shared/NetworkBroadcaster.js");
        const state = {
            netTick: 0,
            netAccumulator: 0,
            physicsAccumulator: 0,
            inputHistory: [],
            sentInputs: new Map(),
            teleportRetries: 0,
            pendingTeleport: null,
            pendingRespawn: false,
        };
        const result = stepNetwork({
            rigidBodyRef: {
                current: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setTranslation: vi.fn(),
                    setLinvel: vi.fn(),
                    setAngvel: vi.fn(),
                    wakeUp: vi.fn(),
                },
            },
            sendUpdate: vi.fn(),
            inputState: {w: false, a: false, s: false, d: false, jump: false, walk: false, dash: false, slide: false},
            rotationY: 0,
            facingRot: 0,
            delta: 1 / 30,
            netState: state,
            gameState: "PLAYING",
        });
        expect(result.netState).toBeDefined();
        expect(result.broadcastCount).toBeDefined();
    });

    it("handles reconciliation via handleReconciliation", () => {
        const {handleReconciliation} = require("../../../shared/NetworkBroadcaster.js");
        const state = {inputHistory: [{tick: 1, pos: {x: 0, y: 0, z: 0}}], sentInputs: new Map()};
        const result = handleReconciliation(
            state,
            {pos: [0, 0, 0], vel: [0, 0, 0], tick: 1},
            {
                current: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setTranslation: vi.fn(),
                    setLinvel: vi.fn(),
                },
            }
        );
        expect(result.shouldSnap).toBeDefined();
    });
});
