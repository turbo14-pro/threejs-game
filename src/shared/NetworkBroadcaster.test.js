import {describe, expect, test, vi} from 'vitest';
import {LOBBY_SPAWN_Y} from "./TeleportManager.js";

import {
    createInitialNetworkState,
    stepNetwork,
    handleReconciliation,
    queueTeleport,
    queueRespawn,
    reapplyInputs,
} from "./NetworkBroadcaster.js";

describe("NetworkBroadcaster", () => {
    const createMockRigidBody = (pos = {x: 0, y: 2.5, z: 0}, vel = {x: 0, y: 0, z: 0}) => ({
        current: {
            translation: vi.fn(() => pos),
            linvel: vi.fn(() => vel),
            setTranslation: vi.fn(),
            setLinvel: vi.fn(),
            setAngvel: vi.fn(),
            wakeUp: vi.fn(),
        },
    });

    const defaultParams = {
        rigidBodyRef: createMockRigidBody(),
        sendUpdate: vi.fn((msg) => 1), // Returns sequenceId
        inputState: {w: false, a: false, s: false, d: false, jump: false, walk: false, dash: false, slide: false},
        rotationY: 0,
        facingRot: 0,
        delta: 1 / 60,
        netState: createInitialNetworkState(),
        gameState: "PLAYING",
    };

    test("createInitialNetworkState returns valid state", () => {
        const state = createInitialNetworkState();
        expect(state.netTick).toBe(0);
        expect(state.netAccumulator).toBe(0);
        expect(state.physicsAccumulator).toBe(0);
        expect(state.inputHistory).toEqual([]);
        expect(state.sentInputs).toBeInstanceOf(Map);
        expect(state.teleportRetries).toBe(0);
        expect(state.pendingTeleport).toBeNull();
        expect(state.pendingRespawn).toBe(false);
    });

    test("stepNetwork does not broadcast when gameState not running", () => {
        const params = {...defaultParams, gameState: "MENU"};
        const result = stepNetwork(params);
        expect(result.broadcastCount).toBe(0);
        expect(params.sendUpdate).not.toHaveBeenCalled();
    });

    test("stepNetwork broadcasts input at 30Hz (sends for next tick)", () => {
        const params = {...defaultParams, delta: 1 / 30}; // Exactly 30Hz
        const result = stepNetwork(params);
        expect(result.broadcastCount).toBe(1);
        // netTick goes 0->1, sends for tick 2 (next tick)
        expect(params.sendUpdate).toHaveBeenCalledWith(expect.objectContaining({type: "input", tick: 2}));
    });

    test("stepNetwork does not broadcast before 30Hz interval", () => {
        const params = {...defaultParams, delta: 1 / 60}; // 60fps, half the interval
        const result1 = stepNetwork(params);
        expect(result1.broadcastCount).toBe(0);

        const result2 = stepNetwork({...params, netState: result1.netState});
        expect(result2.broadcastCount).toBe(1);
    });

    test("stepNetwork sends legacy position every 2 ticks", () => {
        const state = createInitialNetworkState();
        const params = {...defaultParams, netState: state, delta: 1 / 30};

        // Tick 1
        stepNetwork(params);
        // Tick 2
        stepNetwork({...params, netState: state});

        // Should have sent legacy position on tick 2
        expect(params.sendUpdate).toHaveBeenCalledWith(expect.objectContaining({pos: expect.any(Array)}));
    });

    test("stepNetwork records input history", () => {
        const state = createInitialNetworkState();
        const params = {...defaultParams, netState: state, delta: 1 / 30};

        stepNetwork(params);
        expect(state.inputHistory.length).toBe(1);
        expect(state.inputHistory[0].tick).toBe(2); // Records for next tick
    });

    test("stepNetwork tracks sent inputs by sequenceId", () => {
        const state = createInitialNetworkState();
        const sendUpdate = vi.fn((msg) => msg.tick * 100); // Unique sequenceId
        const params = {...defaultParams, netState: state, sendUpdate, delta: 1 / 30};

        stepNetwork(params);
        expect(state.sentInputs.size).toBe(1);
        expect(state.sentInputs.has(200)).toBe(true); // tick 2 * 100
    });

    test("queueTeleport sets pending teleport", () => {
        const state = createInitialNetworkState();
        queueTeleport(state, {x: 10, y: 20, z: 30});
        expect(state.pendingTeleport).toEqual({x: 10, y: 20, z: 30});
        expect(state.teleportRetries).toBe(0);
    });

    test("queueRespawn sets pending respawn", () => {
        const state = createInitialNetworkState();
        queueRespawn(state);
        expect(state.pendingRespawn).toBe(true);
    });

    test("handleReconciliation returns snap correction on desync (X/Z diff)", () => {
        const state = createInitialNetworkState();
        state.inputHistory = [
            {
                tick: 5,
                pos: {x: 10, y: 2.5, z: 10}, // Client predicted position (X/Z diff from server)
                input: {w: true, a: false, s: false, d: false, jump: false, walk: false, dash: false, slide: false},
                camRot: 0,
                facingRot: 0,
            },
        ];
        state.sentInputs.set(100, {tick: 5, pos: {x: 10, y: 2.5, z: 10}, input: {}, camRot: 0, facingRot: 0});

        const rigidBodyRef = createMockRigidBody({x: 10, y: 2.5, z: 10});
        const serverState = {
            tick: 5,
            pos: [0, 2.5, 0], // Server says we're at origin (X/Z desync > 0.3)
            vel: [0, 0, 0],
            lastProcessedSeq: 100,
        };

        const result = handleReconciliation(state, serverState, rigidBodyRef);
        expect(result.shouldSnap).toBe(true);
        expect(result.correctedPos).toEqual({x: 0, y: 2.5, z: 0});
        // handleReconciliation returns corrections, doesn't apply them directly
        expect(rigidBodyRef.current.setTranslation).not.toHaveBeenCalled();
    });

    test("handleReconciliation does not snap when within threshold", () => {
        const state = createInitialNetworkState();
        state.inputHistory = [
            {
                tick: 5,
                pos: {x: 0.1, y: 2.5, z: 0.1}, // Close to server in X/Z
                input: {w: true, a: false, s: false, d: false, jump: false, walk: false, dash: false, slide: false},
                camRot: 0,
                facingRot: 0,
            },
        ];

        const rigidBodyRef = createMockRigidBody({x: 0.1, y: 2.5, z: 0.1});
        const serverState = {
            tick: 5,
            pos: [0, 2.5, 0], // Within 0.3 threshold in X/Z
            vel: [0, 0, 0],
            lastProcessedSeq: 100,
        };

        const result = handleReconciliation(state, serverState, rigidBodyRef);
        expect(result.shouldSnap).toBe(false);
    });

    test("handleReconciliation cleans up acknowledged sentInputs on desync", () => {
        const state = createInitialNetworkState();
        state.inputHistory = [
            {
                tick: 5,
                pos: {x: 10, y: 2.5, z: 10}, // Desync in X/Z
                input: {w: true},
                camRot: 0,
                facingRot: 0,
            },
        ];
        state.sentInputs.set(50, {tick: 1, pos: {x: 0, y: 0, z: 0}, input: {}, camRot: 0, facingRot: 0});
        state.sentInputs.set(100, {tick: 5, pos: {x: 10, y: 2.5, z: 10}, input: {}, camRot: 0, facingRot: 0});
        state.sentInputs.set(150, {tick: 10, pos: {x: 0, y: 0, z: 0}, input: {}, camRot: 0, facingRot: 0});

        const rigidBodyRef = createMockRigidBody({x: 10, y: 2.5, z: 10});
        const serverState = {
            tick: 5,
            pos: [0, 2.5, 0], // Desync
            vel: [0, 0, 0],
            lastProcessedSeq: 100, // Acknowledged up to 100
        };

        handleReconciliation(state, serverState, rigidBodyRef);
        expect(state.sentInputs.has(50)).toBe(false);
        expect(state.sentInputs.has(100)).toBe(false);
        expect(state.sentInputs.has(150)).toBe(true); // Not acknowledged yet
    });

    test("handleReconciliation cleans up old history on desync", () => {
        const state = createInitialNetworkState();
        state.inputHistory = [
            {tick: 1, pos: {x: 0, y: 0, z: 0}, input: {}, camRot: 0, facingRot: 0},
            {tick: 5, pos: {x: 10, y: 2.5, z: 10}, input: {}, camRot: 0, facingRot: 0}, // Desync entry
            {tick: 10, pos: {x: 0, y: 0, z: 0}, input: {}, camRot: 0, facingRot: 0},
        ];

        const rigidBodyRef = createMockRigidBody({x: 10, y: 2.5, z: 10});
        const serverState = {
            tick: 5,
            pos: [0, 2.5, 0], // Desync
            vel: [0, 0, 0],
            lastProcessedSeq: 100,
        };

        handleReconciliation(state, serverState, rigidBodyRef);
        expect(state.inputHistory.length).toBe(1);
        expect(state.inputHistory[0].tick).toBe(10);
    });

    test("handleReconciliation corrects velocity drift", () => {
        const state = createInitialNetworkState();
        state.inputHistory = [
            {
                tick: 5,
                pos: {x: 10, y: 2.5, z: 10}, // Desync in X/Z to trigger snap
                input: {w: true, a: false, s: false, d: false, jump: false, walk: false, dash: false, slide: false},
                camRot: 0,
                facingRot: 0,
            },
        ];

        const rigidBodyRef = createMockRigidBody({x: 10, y: 2.5, z: 10}, {x: 100, y: 0, z: 0}); // Big velocity drift
        const serverState = {
            tick: 5,
            pos: [0, 2.5, 0], // Desync
            vel: [0, 0, 0], // Server says velocity is 0
            lastProcessedSeq: 100,
        };

        const result = handleReconciliation(state, serverState, rigidBodyRef);
        expect(result.shouldSnap).toBe(true);
        expect(result.correctedVel).toEqual({x: 0, y: 0, z: 0});
        // Returns correction, doesn't apply directly
        expect(rigidBodyRef.current.setLinvel).not.toHaveBeenCalled();
    });

    test("handleReconciliation returns unacknowledged inputs for re-application", () => {
        const state = createInitialNetworkState();
        state.inputHistory = [
            {tick: 5, pos: {x: 10, y: 2.5, z: 10}, input: {w: true}, camRot: 0, facingRot: 0}, // Desync
            {tick: 6, pos: {x: 0, y: 2.5, z: 0}, input: {w: true}, camRot: 0, facingRot: 0},
            {tick: 7, pos: {x: 0, y: 2.5, z: 0}, input: {w: true}, camRot: 0, facingRot: 0},
        ];
        state.sentInputs.set(100, {tick: 5, pos: {x: 10, y: 2.5, z: 10}, input: {w: true}, camRot: 0, facingRot: 0});
        state.sentInputs.set(101, {tick: 6, pos: {x: 0, y: 2.5, z: 0}, input: {w: true}, camRot: 0, facingRot: 0});
        state.sentInputs.set(102, {tick: 7, pos: {x: 0, y: 2.5, z: 0}, input: {w: true}, camRot: 0, facingRot: 0});

        const rigidBodyRef = createMockRigidBody({x: 10, y: 2.5, z: 10});
        const serverState = {
            tick: 5,
            pos: [0, 2.5, 0], // Desync
            vel: [0, 0, 0],
            lastProcessedSeq: 100, // Only tick 5 acknowledged
        };

        const result = handleReconciliation(state, serverState, rigidBodyRef);
        expect(result.unacknowledgedInputs).toBeDefined();
        expect(result.unacknowledgedInputs.length).toBe(2); // Ticks 6 and 7
        expect(result.unacknowledgedInputs[0].tick).toBe(6);
        expect(result.unacknowledgedInputs[1].tick).toBe(7);
    });

    test("reapplyInputs applies velocity for unacknowledged inputs", () => {
        const rigidBodyRef = createMockRigidBody();
        const unacknowledged = [
            {
                tick: 6,
                pos: {x: 0, y: 2.5, z: 0},
                input: {w: true, a: false, s: false, d: false, walk: false},
                camRot: 0,
                facingRot: 0,
            },
            {
                tick: 7,
                pos: {x: 0, y: 2.5, z: 0},
                input: {w: true, a: false, s: false, d: false, walk: false},
                camRot: 0,
                facingRot: 0,
            },
        ];

        const computeVelocity = vi.fn(() => ({vx: 0, vz: -35})); // Sprint speed forward
        const getWalkSpeed = vi.fn(() => 4);
        const getSprintSpeed = vi.fn(() => 35);

        reapplyInputs(unacknowledged, rigidBodyRef, 0, computeVelocity, getWalkSpeed, getSprintSpeed);

        expect(computeVelocity).toHaveBeenCalledTimes(2);
        expect(rigidBodyRef.current.setLinvel).toHaveBeenCalledTimes(2);
    });

    test("stepNetwork handles teleport retry logic", () => {
        const state = createInitialNetworkState();
        queueTeleport(state, {x: 100, y: 15, z: 100});

        const rigidBodyRef = createMockRigidBody({x: 100, y: 15, z: 100}); // Already at target
        const params = {...defaultParams, netState: state, rigidBodyRef, delta: 1 / 60};

        stepNetwork(params);
        expect(state.pendingTeleport).toBeNull();
        expect(state.teleportRetries).toBe(0);
    });

    test("stepNetwork handles respawn", () => {
        const state = createInitialNetworkState();
        queueRespawn(state);

        const rigidBodyRef = createMockRigidBody();
        const params = {...defaultParams, netState: state, rigidBodyRef, delta: 1 / 60};

        stepNetwork(params);
        expect(state.pendingRespawn).toBe(false);
        expect(rigidBodyRef.current.setTranslation).toHaveBeenCalledWith({x: 0, y: LOBBY_SPAWN_Y, z: 0}, true);
    });

    test("sanitizeTeleportTarget rejects NaN", () => {
        const state = createInitialNetworkState();
        queueTeleport(state, {x: NaN, y: 15, z: 100});

        const rigidBodyRef = createMockRigidBody();
        const params = {...defaultParams, netState: state, rigidBodyRef, delta: 1 / 60};

        stepNetwork(params);
        expect(state.pendingTeleport).toBeNull();
    });

    test("sanitizeTeleportTarget clamps to bounds", () => {
        const state = createInitialNetworkState();
        queueTeleport(state, {x: 1000, y: 15, z: 1000}); // Beyond bounds

        const rigidBodyRef = createMockRigidBody({x: 290, y: 15, z: 290}); // Clamped position
        const params = {...defaultParams, netState: state, rigidBodyRef, delta: 1 / 60};

        stepNetwork(params);
        // Should eventually confirm at clamped position
    });
});
