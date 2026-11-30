import {describe, it, expect, beforeEach} from "vitest";
import * as THREE from "three";

// Mock the Rapier physics engine before importing characterControl
beforeEach(() => {
    // Set up global mocks for Rapier
    global.Rapier = {
        Ball: class Ball {
            constructor(radius) {
                this.radius = radius;
            }
        },
        Capsule: class Capsule {
            constructor(halfHeight, radius) {
                this.halfHeight = halfHeight;
                this.radius = radius;
            }
        },
        world: {
            castShape: () => null,
        },
    };
});

import {characterControl} from "../shared/characterControl";

describe("characterControl module", () => {
    describe("calculateMovementDirection", () => {
        it("should calculate direction vector from moveX and moveZ", () => {
            const {direction, moving} = characterControl.calculateMovementDirection({}, 1, 0);

            expect(direction).toBeInstanceOf(THREE.Vector3);
            expect(moving).toBe(true);
        });

        it("should return false for moving when direction is zero", () => {
            const {direction, moving} = characterControl.calculateMovementDirection({}, 0, 0);

            expect(moving).toBe(false);
        });
    });

    describe("calculateSpeed", () => {
        it("should calculate speed with walking input", () => {
            const speed = characterControl.calculateSpeed(
                true,
                {category: "speed", rarity: "common"},
                {movement: {walkSpeed: 4, sprintSpeed: 35}}
            );

            expect(speed).toBeGreaterThan(0);
        });

        it("should calculate sprint speed", () => {
            const speed = characterControl.calculateSpeed(
                false,
                {category: "none", rarity: "none"},
                {movement: {walkSpeed: 4, sprintSpeed: 35}}
            );

            expect(speed).toBe(35); // sprintSpeed
        });
    });

    describe("checkGrounded", () => {
        it("should return false when playerPos is invalid", () => {
            const grounded = characterControl.checkGrounded(
                {x: NaN, y: 10, z: 0},
                {world: {castShape: () => null}},
                {current: {userData: {_groundShape: new global.Rapier.Ball(0.3)}, rigidBody: {}}}
            );

            expect(grounded).toBe(false);
        });

        it("should return false when groundShape is missing", () => {
            const grounded = characterControl.checkGrounded(
                {x: 0, y: 10, z: 0},
                {world: {castShape: () => null}},
                {current: {userData: {}}, rigidBody: {}}
            );

            expect(grounded).toBe(false);
        });
    });

    describe("processInput", () => {
        it("should process keyboard and gamepad input", () => {
            const result = characterControl.processInput(
                {
                    forward: false,
                    backward: false,
                    left: false,
                    right: false,
                    walk: false,
                    jump: false,
                    slide: false,
                    dash: false,
                },
                {axes: {lx: 0, ly: 0}, buttons: []},
                {x: 0, y: 0, walk: false}
            );

            expect(result).toHaveProperty("moveX");
            expect(result).toHaveProperty("moveZ");
            expect(result).toHaveProperty("walkingInput");
            expect(result).toHaveProperty("jumpingInput");
            expect(result).toHaveProperty("slidingInput");
            expect(result).toHaveProperty("dashInput");
        });

        it("should sanitize NaN gamepad axes", () => {
            const result = characterControl.processInput(
                {
                    forward: false,
                    backward: false,
                    left: false,
                    right: false,
                    walk: false,
                    jump: false,
                    slide: false,
                    dash: false,
                },
                {axes: {lx: NaN, ly: 0}, buttons: []},
                {x: 0, y: 0, walk: false}
            );

            expect(result.moveX).toBe(0); // NaN should be sanitized to 0
        });
    });

    describe("executeSlide", () => {
        it("should handle slide start conditions", () => {
            const result = characterControl.executeSlide(
                {slide: true, walk: false, jump: false, moveX: 1, moveZ: 0},
                {
                    isSliding: false,
                    currentlyGrounded: true,
                    moving: true,
                    slideCooldown: 0,
                    intendedSlideDuration: 0.6,
                    slideSoundRef: {current: null},
                    slideFadeRef: false,
                },
                {current: {linvel: () => ({x: 10, y: 0, z: 0}), setLinvel: () => {}}},
                {playPositional: () => ({current: null})},
                {current: null},
                () => {},
                () => true
            );

            // Should not set isSliding to true immediately without proper conditions
            // but the function should execute without error
            expect(result).toBeDefined();
        });

        it("should handle slide end conditions", () => {
            const result = characterControl.executeSlide(
                {slide: false, walk: false, jump: false, moveX: 0, moveZ: 0},
                {
                    isSliding: true,
                    currentlyGrounded: false, // Not grounded → should end slide
                    moving: true,
                    slideCooldown: 0.5,
                    intendedSlideDuration: 0.6,
                    slideSoundRef: {current: {volume: 1}},
                    slideFadeRef: false,
                },
                {current: {linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: () => {}}},
                {playPositional: () => ({current: null})},
                {current: null},
                () => {},
                () => true
            );

            expect(result.isSliding).toBe(false); // Should end slide when not grounded
        });
    });

    describe("executeDash", () => {
        it("should handle dash activation", () => {
            const result = characterControl.executeDash(
                {dash: true},
                {
                    isDashing: false,
                    dashCooldown: 5,
                    powerUp: {category: "speed", rarity: "common"},
                    rigidBodyRef: {current: {linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: () => {}}},
                    soundManager: {playPositional: () => ({current: null})},
                    playerGroupRef: {current: null},
                    setDashBlur: () => {},
                    triggerRipple: () => {},
                },
                () => true
            );

            expect(result).toBeDefined();
        });

        it("should handle dash end when speed drops", () => {
            const result = characterControl.executeDash(
                {dash: false},
                {
                    isDashing: true,
                    dashCooldown: 0,
                    powerUp: {category: "none", rarity: "none"},
                    rigidBodyRef: {current: {linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: () => {}}},
                    soundManager: {playPositional: () => ({current: null})},
                    playerGroupRef: {current: null},
                    setDashBlur: () => {},
                    triggerRipple: () => {},
                },
                () => true
            );

            expect(result.isDashing).toBe(false); // Should end dash
        });
    });

    describe("executeJump", () => {
        it("should handle jump when grounded", () => {
            const result = characterControl.executeJump(
                true, // jumpingInput
                true, // currentlyGrounded
                true, // veryCloseToGround
                0, // currentVelocityY
                "none", // jumpPhase
                0, // jumpCount
                1, // maxJumps
                {} // animConfig
            );

            expect(result.currentPhase).toBeDefined();
            expect(result.newJumpCount).toBe(0); // Should reset on grounded
        });

        it("should handle double jump when in air", () => {
            const result = characterControl.executeJump(
                true, // jumpingInput
                false, // currentlyGrounded
                false, // veryCloseToGround
                -1, // currentVelocityY (negative = falling)
                "air", // jumpPhase
                0, // jumpCount
                2, // maxJumps (allows double jump)
                {} // animConfig
            );

            expect(result.currentPhase).toBeDefined();
        });
    });

    describe("sanitizeTeleportTarget", () => {
        it("should sanitize valid target", () => {
            const result = characterControl.sanitizeTeleportTarget({x: 100, y: 50, z: 100});

            expect(result).toEqual({x: 100, y: 50, z: 100});
        });

        it("should clamp target within bounds", () => {
            const result = characterControl.sanitizeTeleportTarget(
                {x: 500, y: 100, z: 500},
                {x: 290, yMin: -50, yMax: 400, z: 290}
            );

            expect(result.x).toBe(290); // Clamped to max
            expect(result.y).toBe(400); // Clamped to max
            expect(result.z).toBe(290); // Clamped to max
        });

        it("should return null for invalid target", () => {
            const result = characterControl.sanitizeTeleportTarget({x: NaN, y: 50, z: 50});

            expect(result).toBeNull();
        });

        it("should return null for null target", () => {
            const result = characterControl.sanitizeTeleportTarget(null);

            expect(result).toBeNull();
        });
    });

    describe("snapTranslation", () => {
        it("should snap valid translation", () => {
            const result = characterControl.snapTranslation({x: 10, y: 20, z: 30});

            expect(result).toEqual({x: 10, y: 20, z: 30});
        });

        it("should return null for invalid translation", () => {
            const result = characterControl.snapTranslation({x: NaN, y: 20, z: 30});

            expect(result).toBeNull();
        });

        it("should return null for null translation", () => {
            const result = characterControl.snapTranslation(null);

            expect(result).toBeNull();
        });
    });
});
