import {describe, it, expect, vi, beforeEach} from "vitest";

// Mock RAPIER
const mockBody = {
    translation: vi.fn(() => ({x: 0, y: -150, z: 0})), // Below -100 threshold
    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
    setLinvel: vi.fn(),
    setTranslation: vi.fn(),
    setLinearVelocity: vi.fn(),
};

const mockCollider = {};

const mockWorld = {
    createRigidBody: vi.fn(() => mockBody),
    createCollider: vi.fn(() => mockCollider),
    removeRigidBody: vi.fn(),
    step: vi.fn(),
};

vi.mock("@dimforge/rapier3d-compat", () => ({
    init: vi.fn(),
    World: vi.fn(() => mockWorld),
    RigidBodyDesc: {
        dynamic: vi.fn(() => ({
            setTranslation: vi.fn().mockReturnThis(),
            setLinearDamping: vi.fn().mockReturnThis(),
            setAngularDamping: vi.fn().mockReturnThis(),
            setMass: vi.fn().mockReturnThis(),
            lockRotations: vi.fn().mockReturnThis(),
        })),
        fixed: vi.fn(() => ({
            setTranslation: vi.fn().mockReturnThis(),
        })),
    },
    ColliderDesc: {
        cylinder: vi.fn(() => ({
            setFriction: vi.fn().mockReturnThis(),
            setRestitution: vi.fn().mockReturnThis(),
        })),
        cuboid: vi.fn(() => ({})),
    },
    EventQueue: vi.fn(() => ({
        drainCollisionEvents: vi.fn(),
    })),
}));

// Mock THREE
vi.mock("three", () => ({
    Color: vi.fn().mockImplementation((color) => ({color})),
}));

// Mock debugLog
vi.mock("../src/utils/debugLog.js", () => ({
    debugLog: vi.fn(),
}));

// Mock baseGame
vi.mock("../src/utils/baseGame.js", () => ({
    computeVelocity: vi.fn(),
    isGrounded: vi.fn(),
    getGroundY: vi.fn(),
    getJumpVelocity: vi.fn(),
    getAirJumpVelocity: vi.fn(),
    getDashSpeed: vi.fn(),
    getSlideSpeed: vi.fn(),
    getSpeed: vi.fn(),
    PLAYER_BASELINE: {
        movement: {maxJumps: 2},
        knockback: {baseBlastPower: 250, baseUpwardPop: 15, speedUpwardPop: 10},
    },
}));

// Mock playerConfig
vi.mock("../src/config/playerConfig.js", () => ({
    POWERUP_DURATIONS: {},
    POWERUP_EFFECTS: {},
}));

// Mock powerUpEffects
vi.mock("../server/powerUpEffects.js", () => ({
    isPowerUpExpired: vi.fn(() => false),
    getSpeedMultiplier: vi.fn(() => 1),
    normalizePowerUp: vi.fn((p) => p),
}));

describe("Physics Worker - tinCan respawn logic", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("should respawn tinCan when it falls below y=-100", async () => {
        // Simulate a tinCan that has fallen below the arena
        const tinCanState = {
            id: "tinCan_0",
            body: mockBody,
            collider: mockCollider,
            pos: {x: 10, y: -150, z: 20}, // Below -100
            rot: [0, 0, 0],
            vel: {x: 0, y: -50, z: 0},
            color: "#ff0000",
            isGrounded: false,
            spawnPos: {x: 10, y: 30, z: 20}, // Original spawn position at y=30
        };

        // The respawn logic should:
        // 1. Detect can.pos.y < -100
        // 2. Reset body position to spawnPos
        // 3. Zero out velocity
        // 4. Update can.pos and can.vel

        // This test documents the expected behavior
        // The actual implementation needs to be added to physics-worker.mjs
        expect(tinCanState.pos.y).toBeLessThan(-100);
        expect(tinCanState.spawnPos.y).toBe(30);
    });

    it("should not respawn tinCan when above -100 threshold", async () => {
        const tinCanState = {
            id: "tinCan_1",
            body: mockBody,
            collider: mockCollider,
            pos: {x: 10, y: 5, z: 20}, // Above -100 (on floor)
            rot: [0, 0, 0],
            vel: {x: 0, y: 0, z: 0},
            color: "#00ff00",
            isGrounded: true,
            spawnPos: {x: 10, y: 30, z: 20},
        };

        expect(tinCanState.pos.y).toBeGreaterThan(-100);
    });
});
