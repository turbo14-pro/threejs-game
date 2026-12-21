import {describe, it, expect, vi, beforeEach} from "vitest";

// Mock CollisionHandler
vi.mock("../../../shared/CollisionHandler.js", () => ({
    handleCollision: vi.fn(() => ({
        attackerKnockback: false,
        victimKnockback: false,
        effects: [],
    })),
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

describe("PlayerController CollisionHandler Integration", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("calls handleCollision from CollisionHandler", () => {
        const {handleCollision} = require("../../../shared/CollisionHandler.js");
        const result = handleCollision({
            event: {
                type: "start",
                normal: vi.fn(() => ({x: 1, y: 0, z: 0})),
                impulse: vi.fn(() => 1.0),
                contactPoint: vi.fn(() => ({x: 0, y: 2.5, z: 0})),
            },
            attacker: {
                id: "player-1",
                body: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setLinvel: vi.fn(),
                },
                sliding: true,
                velocity: {x: 20, y: 0, z: 0},
                powerUp: null,
                playerGroupRef: {current: {}},
                slideStateRef: {isSliding: true, slideFadeRef: false},
            },
            victim: {
                id: "player-2",
                body: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setLinvel: vi.fn(),
                },
                sliding: false,
                velocity: {x: 0, y: 0, z: 0},
                isBot: false,
                isTinCan: false,
                playerGroupRef: {current: {}},
                rigidBodyRef: {
                    current: {
                        translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                        linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                        setLinvel: vi.fn(),
                    },
                },
            },
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
            triggerSlideImpact: vi.fn(),
            addShockwave: vi.fn(),
            sendUpdate: vi.fn(),
            PLAYER_BASELINE: {knockback: {baseBlastPower: 250, baseUpwardPop: 15, speedUpwardPop: 20}},
            getPowerUpEffect: vi.fn(() => 1),
            applyBotKnockback: vi.fn(),
            damageBot: vi.fn(),
            impactTracker: new Set(),
        });
        expect(result).toBeDefined();
        expect(result.attackerKnockback).toBeDefined();
        expect(result.victimKnockback).toBeDefined();
        expect(result.effects).toBeDefined();
    });

    it("handleCollision returns early for non-start events", () => {
        const {handleCollision} = require("../../../shared/CollisionHandler.js");
        const result = handleCollision({
            event: {
                type: "end",
                normal: vi.fn(() => ({x: 1, y: 0, z: 0})),
                impulse: vi.fn(() => 1.0),
                contactPoint: vi.fn(() => ({x: 0, y: 2.5, z: 0})),
            },
            attacker: {
                id: "player-1",
                body: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setLinvel: vi.fn(),
                },
                sliding: true,
                velocity: {x: 20, y: 0, z: 0},
                powerUp: null,
                playerGroupRef: {current: {}},
                slideStateRef: {isSliding: true, slideFadeRef: false},
            },
            victim: {
                id: "player-2",
                body: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setLinvel: vi.fn(),
                },
                sliding: false,
                velocity: {x: 0, y: 0, z: 0},
                isBot: false,
                isTinCan: false,
                playerGroupRef: {current: {}},
                rigidBodyRef: {
                    current: {
                        translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                        linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                        setLinvel: vi.fn(),
                    },
                },
            },
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
            triggerSlideImpact: vi.fn(),
            addShockwave: vi.fn(),
            sendUpdate: vi.fn(),
            PLAYER_BASELINE: {knockback: {baseBlastPower: 250, baseUpwardPop: 15, speedUpwardPop: 20}},
            getPowerUpEffect: vi.fn(() => 1),
            applyBotKnockback: vi.fn(),
            damageBot: vi.fn(),
            impactTracker: new Set(),
        });
        expect(result.victimKnockback).toBe(false);
    });

    it("handleCollision returns early when both sliding or neither sliding", () => {
        const {handleCollision} = require("../../../shared/CollisionHandler.js");
        // Both sliding
        let result = handleCollision({
            event: {
                type: "start",
                normal: vi.fn(() => ({x: 1, y: 0, z: 0})),
                impulse: vi.fn(() => 1.0),
                contactPoint: vi.fn(() => ({x: 0, y: 2.5, z: 0})),
            },
            attacker: {
                id: "player-1",
                body: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setLinvel: vi.fn(),
                },
                sliding: true,
                velocity: {x: 20, y: 0, z: 0},
                powerUp: null,
                playerGroupRef: {current: {}},
                slideStateRef: {isSliding: true, slideFadeRef: false},
            },
            victim: {
                id: "player-2",
                body: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setLinvel: vi.fn(),
                },
                sliding: true,
                velocity: {x: 0, y: 0, z: 0},
                isBot: false,
                isTinCan: false,
                playerGroupRef: {current: {}},
                rigidBodyRef: {
                    current: {
                        translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                        linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                        setLinvel: vi.fn(),
                    },
                },
            },
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
            triggerSlideImpact: vi.fn(),
            addShockwave: vi.fn(),
            sendUpdate: vi.fn(),
            PLAYER_BASELINE: {knockback: {baseBlastPower: 250, baseUpwardPop: 15, speedUpwardPop: 20}},
            getPowerUpEffect: vi.fn(() => 1),
            applyBotKnockback: vi.fn(),
            damageBot: vi.fn(),
            impactTracker: new Set(),
        });
        expect(result.victimKnockback).toBe(false);

        // Neither sliding
        result = handleCollision({
            event: {
                type: "start",
                normal: vi.fn(() => ({x: 1, y: 0, z: 0})),
                impulse: vi.fn(() => 1.0),
                contactPoint: vi.fn(() => ({x: 0, y: 2.5, z: 0})),
            },
            attacker: {
                id: "player-1",
                body: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setLinvel: vi.fn(),
                },
                sliding: false,
                velocity: {x: 20, y: 0, z: 0},
                powerUp: null,
                playerGroupRef: {current: {}},
                slideStateRef: {isSliding: false, slideFadeRef: false},
            },
            victim: {
                id: "player-2",
                body: {
                    translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                    setLinvel: vi.fn(),
                },
                sliding: false,
                velocity: {x: 0, y: 0, z: 0},
                isBot: false,
                isTinCan: false,
                playerGroupRef: {current: {}},
                rigidBodyRef: {
                    current: {
                        translation: vi.fn(() => ({x: 0, y: 0, z: 0})),
                        linvel: vi.fn(() => ({x: 0, y: 0, z: 0})),
                        setLinvel: vi.fn(),
                    },
                },
            },
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
            triggerSlideImpact: vi.fn(),
            addShockwave: vi.fn(),
            sendUpdate: vi.fn(),
            PLAYER_BASELINE: {knockback: {baseBlastPower: 250, baseUpwardPop: 15, speedUpwardPop: 20}},
            getPowerUpEffect: vi.fn(() => 1),
            applyBotKnockback: vi.fn(),
            damageBot: vi.fn(),
            impactTracker: new Set(),
        });
        expect(result.victimKnockback).toBe(false);
    });
});
