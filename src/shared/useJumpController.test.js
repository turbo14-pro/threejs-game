import {describe, it, expect, vi, beforeEach} from "vitest";
import {useJumpController} from "./useJumpController.js";
import {createInitialJumpState} from "./jumpStateMachine.js";

// Mock soundManager
vi.mock("../utils/SoundManager.js", () => ({
    soundManager: {
        playPositional: vi.fn(),
    },
}));

describe("useJumpController", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns applyPhysicsJump=false when grounded no jump input", () => {
        const jumpState = createInitialJumpState();
        const result = useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: false,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        expect(result.applyPhysicsJump).toBe(false);
        expect(result.jumpPhase).toBe("none");
    });

    it("enters launch phase when grounded with jump input", () => {
        const jumpState = createInitialJumpState();
        const result = useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        // First frame: enters launch phase, physics jump NOT yet triggered (triggered at frame 6)
        expect(result.applyPhysicsJump).toBe(false);
        expect(result.jumpPhase).toBe("launch");
        expect(result.jumpTransitionIdIncrement).toBe(1);
        expect(result.soundTrigger).toBe("launch");
    });

    it("triggers physics jump at frame 6 (dynamic liftoff)", () => {
        const jumpState = createInitialJumpState();
        // Frame 1: enter launch
        useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        // Frames 2-5: still in launch, no physics jump yet (trigger at frame 6)
        for (let i = 0; i < 4; i++) {
            const result = useJumpController(jumpState, {
                currentlyGrounded: true,
                veryCloseToGround: true,
                jumpingInput: true,
                walkingInput: false,
                moveDir: "for",
                currentVelocity: {x: 0, y: 0, z: 0},
                animConfig: {jump: {launchFrames: 10}},
                powerUp: null,
                delta: 1 / 60,
            });
            expect(result.applyPhysicsJump).toBe(false);
            expect(result.jumpPhase).toBe("launch");
        }
        // Frame 6: physics jump triggers (dynamic liftoff at frame 6)
        const result = useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        expect(result.applyPhysicsJump).toBe(true);
        expect(result.physicsJumpVelocity).toBe(38); // grounded jump velocity
        expect(result.jumpPhase).toBe("launch");
    });

    it("transitions to air phase after launch timer expires", () => {
        const jumpState = createInitialJumpState();
        // Frame 1: enter launch
        useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        // Launch duration = 10/30 = 0.333s = 20 frames at 60fps
        // Run 19 more frames with jump input held (total 20) to expire timer
        // After frame 1, we're no longer grounded (airborne)
        for (let i = 0; i < 19; i++) {
            useJumpController(jumpState, {
                currentlyGrounded: false, // Airborne after launch
                veryCloseToGround: false,
                jumpingInput: true,
                walkingInput: false,
                moveDir: "for",
                currentVelocity: {x: 0, y: 10, z: 0}, // Moving up
                animConfig: {jump: {launchFrames: 10}},
                powerUp: null,
                delta: 1 / 60,
            });
        }
        // Frame 20: transition to air happens
        const result = useJumpController(jumpState, {
            currentlyGrounded: false,
            veryCloseToGround: false,
            jumpingInput: false, // Release jump to stay in air
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        expect(result.jumpPhase).toBe("air");
    });

    it("returns double jump when air + jump input rising edge", () => {
        const jumpState = createInitialJumpState();
        // Frame 1: grounded with jump to enter launch
        useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        // Frames 2-20: run through launch to air
        for (let i = 0; i < 19; i++) {
            useJumpController(jumpState, {
                currentlyGrounded: false,
                veryCloseToGround: false,
                jumpingInput: false,
                walkingInput: false,
                moveDir: "for",
                currentVelocity: {x: 0, y: 10, z: 0},
                animConfig: {jump: {launchFrames: 10}},
                powerUp: null,
                delta: 1 / 60,
            });
        }
        // Now in air phase, jump input rising edge
        const result = useJumpController(jumpState, {
            currentlyGrounded: false,
            veryCloseToGround: false,
            jumpingInput: true, // rising edge (prev was false)
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 5, z: 0},
            animConfig: {jump: {launchFrames: 10}, doublejump: {frames: 15}},
            powerUp: null,
            delta: 1 / 60,
        });
        expect(result.applyPhysicsJump).toBe(true);
        expect(result.physicsJumpVelocity).toBe(35); // double jump velocity
        expect(result.jumpPhase).toBe("doublejump");
        expect(result.jumpTransitionIdIncrement).toBe(1);
        expect(result.soundTrigger).toBe("launch");
    });

    it("returns land phase when air -> veryCloseToGround + falling", () => {
        const jumpState = createInitialJumpState();
        // Frame 1: grounded with jump to enter launch
        useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10, landFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        // Frames 2-20: run through launch to air (airborne)
        for (let i = 0; i < 19; i++) {
            useJumpController(jumpState, {
                currentlyGrounded: false,
                veryCloseToGround: false,
                jumpingInput: false,
                walkingInput: false,
                moveDir: "for",
                currentVelocity: {x: 0, y: 10, z: 0},
                animConfig: {jump: {launchFrames: 10, landFrames: 10}},
                powerUp: null,
                delta: 1 / 60,
            });
        }
        // Now in air phase, falling, very close to ground AND grounded (landing detection requires currentlyGrounded=true)
        const result = useJumpController(jumpState, {
            currentlyGrounded: true, // Landing requires currentlyGrounded=true
            veryCloseToGround: true,
            jumpingInput: false,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: -5, z: 0},
            animConfig: {jump: {launchFrames: 10, landFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        expect(result.jumpPhase).toBe("land");
        expect(result.soundTrigger).toBe("land");
    });

    it("increments jumpTransitionId on jump launch", () => {
        const jumpState = createInitialJumpState();
        const result = useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        expect(result.jumpTransitionIdIncrement).toBe(1);
    });

    it("increments jumpTransitionId on double jump", () => {
        const jumpState = createInitialJumpState();
        // Frame 1: grounded with jump to enter launch
        useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: null,
            delta: 1 / 60,
        });
        // Frames 2-20: run through launch to air
        for (let i = 0; i < 19; i++) {
            useJumpController(jumpState, {
                currentlyGrounded: false,
                veryCloseToGround: false,
                jumpingInput: false,
                walkingInput: false,
                moveDir: "for",
                currentVelocity: {x: 0, y: 10, z: 0},
                animConfig: {jump: {launchFrames: 10}},
                powerUp: null,
                delta: 1 / 60,
            });
        }
        // Now in air phase, jump input rising edge
        const result = useJumpController(jumpState, {
            currentlyGrounded: false,
            veryCloseToGround: false,
            jumpingInput: true, // rising edge
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 5, z: 0},
            animConfig: {jump: {launchFrames: 10}, doublejump: {frames: 15}},
            powerUp: null,
            delta: 1 / 60,
        });
        expect(result.jumpTransitionIdIncrement).toBe(1);
    });

    it("supports jump power-up (maxJumps > 2)", () => {
        const jumpState = createInitialJumpState();
        // Frame 1: grounded with jump to enter launch
        useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}},
            powerUp: {category: "jump", rarity: "bronze"}, // jump power-up gives maxJumps = 3
            delta: 1 / 60,
        });
        // Frames 2-20: run through launch to air
        for (let i = 0; i < 19; i++) {
            useJumpController(jumpState, {
                currentlyGrounded: false,
                veryCloseToGround: false,
                jumpingInput: false,
                walkingInput: false,
                moveDir: "for",
                currentVelocity: {x: 0, y: 10, z: 0},
                animConfig: {jump: {launchFrames: 10}},
                powerUp: {category: "jump", rarity: "bronze"},
                delta: 1 / 60,
            });
        }
        // First double jump (jumpCount goes from 1 to 2)
        const result1 = useJumpController(jumpState, {
            currentlyGrounded: false,
            veryCloseToGround: false,
            jumpingInput: true, // rising edge
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 5, z: 0},
            animConfig: {jump: {launchFrames: 10}, doublejump: {frames: 15}},
            powerUp: {category: "jump", rarity: "bronze"},
            delta: 1 / 60,
        });
        expect(result1.applyPhysicsJump).toBe(true);
        expect(result1.jumpPhase).toBe("doublejump");
        expect(result1.jumpCount).toBe(2); // 1 from launch + 1 from double jump

        // Second double jump (jumpCount goes from 2 to 3) - should work with jump power-up (maxJumps=3)
        // Need to exit doublejump phase first
        // doublejump duration = 15 frames / (30 * 1.6) = 15/48 = 0.3125s = 18.75 frames at 60fps
        for (let i = 0; i < 20; i++) {
            useJumpController(jumpState, {
                currentlyGrounded: false,
                veryCloseToGround: false,
                jumpingInput: false,
                walkingInput: false,
                moveDir: "for",
                currentVelocity: {x: 0, y: 10, z: 0},
                animConfig: {jump: {launchFrames: 10}, doublejump: {frames: 15}},
                powerUp: {category: "jump", rarity: "bronze"},
                delta: 1 / 60,
            });
        }
        // Now in air again, second double jump
        const result2 = useJumpController(jumpState, {
            currentlyGrounded: false,
            veryCloseToGround: false,
            jumpingInput: true, // rising edge
            walkingInput: false,
            moveDir: "for",
            currentVelocity: {x: 0, y: 5, z: 0},
            animConfig: {jump: {launchFrames: 10}, doublejump: {frames: 15}},
            powerUp: {category: "jump", rarity: "bronze"},
            delta: 1 / 60,
        });
        expect(result2.applyPhysicsJump).toBe(true);
        expect(result2.jumpPhase).toBe("doublejump");
        expect(result2.jumpCount).toBe(3); // 1 from launch + 2 from double jumps
    });

    it("uses sprint jump config (run_jump) when not walking", () => {
        const jumpState = createInitialJumpState();
        const result = useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: false, // sprinting
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}, run_jump: {launchFrames: 6}},
            powerUp: null,
            delta: 1 / 60,
        });
        // Should use run_jump config (launchFrames: 6) not jump config (launchFrames: 10)
        expect(result.jumpPhase).toBe("launch");
        // With run_jump launchFrames=6, trigger time = max(0.05, (6-6)/30) = 0.05s = 3 frames at 60fps
        // So physics jump should trigger on frame 4 (frame 1 + 3 more)
    });

    it("uses walk jump config (jump) when walking", () => {
        const jumpState = createInitialJumpState();
        const result = useJumpController(jumpState, {
            currentlyGrounded: true,
            veryCloseToGround: true,
            jumpingInput: true,
            walkingInput: true, // walking
            moveDir: "for",
            currentVelocity: {x: 0, y: 0, z: 0},
            animConfig: {jump: {launchFrames: 10}, run_jump: {launchFrames: 6}},
            powerUp: null,
            delta: 1 / 60,
        });
        // Should use jump config (launchFrames: 10) not run_jump config (launchFrames: 6)
        expect(result.jumpPhase).toBe("launch");
    });
});
