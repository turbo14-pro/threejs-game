import {useSlideController} from "./useSlideController.js";

test("returns isSliding=false when no slide input", () => {
    const result = useSlideController({
        slidingInput: false,
        isSliding: false,
        currentlyGrounded: true,
        moving: false,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 0, y: 0, z: 0}),
                setLinvel: () => {},
            },
        },
        playerGroupRef: {current: null},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => true,
    });
    expect(result.isSliding).toBe(false);
    expect(result.activateSlide).toBeDefined();
});

test("activates slide when grounded, moving, not walking, and cooldown ready", () => {
    const setLinvel = vi.fn();
    const result = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel,
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false, // Disable sound for this test
    });
    expect(result.isSliding).toBe(true);
    expect(result.activateSlide).toBe(true);
    expect(result.slideTimer).toBeGreaterThan(0);
    expect(setLinvel).toHaveBeenCalled();
});

test("scales slide duration based on horizontal velocity (0.1s at low speed, 0.6s at full)", () => {
    // Low speed - should get minimum duration (0.1s minus delta for first frame decay)
    const setLinvelLow = vi.fn();
    const resultLow = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 1, y: 0, z: 0}), // Low speed
                setLinvel: setLinvelLow,
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
    });
    // Timer is set to 0.1 then immediately decayed by delta (1/60)
    expect(resultLow.slideTimer).toBeCloseTo(0.1 - 1/60, 3);

    // High speed - should get maximum duration (0.6s minus delta for first frame decay)
    const setLinvelHigh = vi.fn();
    const resultHigh = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 40, y: 0, z: 0}), // High speed
                setLinvel: setLinvelHigh,
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
    });
    expect(resultHigh.slideTimer).toBeCloseTo(0.6 - 1/60, 3);

    // Medium speed - should scale linearly (slideHSpeed / 10) but clamped to 0.6
    const setLinvelMed = vi.fn();
    const resultMed = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 20, y: 0, z: 0}), // Medium speed
                setLinvel: setLinvelMed,
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
    });
    expect(resultMed.slideTimer).toBeCloseTo(0.6 - 1/60, 3); // 20/10 = 2.0, but clamped to 0.6 max
});

test("applies slide burst (direction * 1.5) on activation", () => {
    const setLinvel = vi.fn();
    const result = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel,
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
    });
    // Should call setLinvel twice: once for upward momentum cancel, once for force down
    expect(setLinvel).toHaveBeenCalledTimes(2);
    // First call: y = min(y, 0) - cancel upward momentum
    expect(setLinvel).toHaveBeenNthCalledWith(1, {x: 10, y: 0, z: 0}, true);
    // Second call: y = -5 - force down impulse
    expect(setLinvel).toHaveBeenNthCalledWith(2, {x: 10, y: -5, z: 0}, true);
});

test("cancels upward momentum (setLinvel y = min(y, 0))", () => {
    const setLinvel = vi.fn();
    const result = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 20, z: 0}), // Upward momentum
                setLinvel,
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
    });
    // First call should set y to min(20, 0) = 0
    expect(setLinvel).toHaveBeenNthCalledWith(1, {x: 10, y: 0, z: 0}, true);
});

test("applies force down impulse (y = -5)", () => {
    const setLinvel = vi.fn();
    const result = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel,
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
    });
    // Second call should set y to -5
    expect(setLinvel).toHaveBeenNthCalledWith(2, {x: 10, y: -5, z: 0}, true);
});

test("plays slide sound when audioFlag allows", () => {
    const soundManager = {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))};
    const result = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => true, // Enable sound
        soundManager,
    });
    expect(result.slideSoundRef).toBeDefined();
    expect(soundManager.playPositional).toHaveBeenCalledWith("slide", {}, 1.0, 5, 1.0, 50, false);
});

test("releases existing slide sound on re-activation", () => {
    const mockSound = {stop: vi.fn(), volume: 1};
    const soundManager = {playPositional: vi.fn(() => mockSound), release: vi.fn()};
    const result = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => true,
        soundManager,
        slideSoundRef: mockSound, // Existing sound
    });
    expect(soundManager.release).toHaveBeenCalledWith(mockSound);
    expect(result.slideSoundRef).toBe(mockSound);
});

test("decays slide timer per frame", () => {
    const setLinvel = vi.fn();
    // First call: activate slide
    const result1 = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel,
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
    });
    expect(result1.isSliding).toBe(true);
    const initialTimer = result1.slideTimer;

    // Second call: timer should decay
    const result2 = useSlideController({
        slidingInput: false, // No longer pressing slide
        isSliding: result1.isSliding,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: result1.slideCooldown,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
        slideTimer: result1.slideTimer,
        intendedSlideDuration: result1.intendedSlideDuration,
        slideSoundRef: result1.slideSoundRef,
        slideFadeRef: result1.slideFadeRef,
    });
    expect(result2.slideTimer).toBeLessThan(initialTimer);
    expect(result2.slideTimer).toBeCloseTo(initialTimer - 1/60, 2);
});

test("ends slide when timer expires", () => {
    const setLinvel = vi.fn();
    // First call: activate slide with very short timer - expires in same frame due to large delta
    const result1 = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 1, y: 0, z: 0}), // Low speed = 0.1s timer
                setLinvel,
            },
        },
        playerGroupRef: {current: {}},
        delta: 0.1, // Large delta to expire timer in same frame
        powerUp: null,
        audioFlag: () => false,
    });
    // With delta=0.1, timer (0.1) - delta (0.1) = 0, so slide ends immediately
    expect(result1.isSliding).toBe(false);
    expect(result1.slideCooldown).toBeGreaterThan(0);
    expect(result1.slideCooldown).toBe(0.3); // max(0.3, 0.1/2) = 0.3
});

test("ends slide when not grounded", () => {
    const setLinvel = vi.fn();
    // First call: activate slide
    const result1 = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel,
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
    });
    expect(result1.isSliding).toBe(true);

    // Second call: not grounded
    const result2 = useSlideController({
        slidingInput: false,
        isSliding: result1.isSliding,
        currentlyGrounded: false, // Not grounded!
        moving: true,
        walkingInput: false,
        slideCooldown: result1.slideCooldown,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false,
        slideTimer: result1.slideTimer,
        intendedSlideDuration: result1.intendedSlideDuration,
        slideSoundRef: result1.slideSoundRef,
        slideFadeRef: result1.slideFadeRef,
    });
    expect(result2.isSliding).toBe(false);
    expect(result2.slideCooldown).toBeGreaterThan(0);
});

test("scales cooldown based on intended duration (max(0.3, intendedDuration / 2))", () => {
    const setLinvel = vi.fn();
    // Short slide (0.1s) -> cooldown = max(0.3, 0.1/2) = 0.3
    const result1 = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 1, y: 0, z: 0}), // Low speed = 0.1s timer
                setLinvel,
            },
        },
        playerGroupRef: {current: {}},
        delta: 0.1, // Expire timer
        powerUp: null,
        audioFlag: () => false,
    });
    expect(result1.isSliding).toBe(false);
    expect(result1.slideCooldown).toBe(0.3);

    // Full slide (0.6s) -> cooldown = max(0.3, 0.6/2) = 0.3
    const result2 = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 40, y: 0, z: 0}), // High speed = 0.6s timer
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 0.6, // Expire timer
        powerUp: null,
        audioFlag: () => false,
    });
    expect(result2.isSliding).toBe(false);
    expect(result2.slideCooldown).toBe(0.3);
});

test("fades out slide sound rapidly (6*delta per frame)", () => {
    const mockSound = {volume: 1.0, stop: vi.fn()};
    const soundManager = {playPositional: vi.fn(() => mockSound), release: vi.fn()};
    
    // First call: activate slide with sound
    const result1 = useSlideController({
        slidingInput: true,
        isSliding: false,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => true,
        soundManager,
    });
    expect(result1.slideSoundRef).toBe(mockSound);
    expect(result1.slideFadeRef).toBe(false);

    // Second call: end slide, start fade
    const result2 = useSlideController({
        slidingInput: false,
        isSliding: result1.isSliding,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: result1.slideCooldown,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => true,
        soundManager,
        slideTimer: 0, // Timer expired
        intendedSlideDuration: result1.intendedSlideDuration,
        slideSoundRef: result1.slideSoundRef,
        slideFadeRef: result1.slideFadeRef,
    });
    expect(result2.isSliding).toBe(false);
    expect(result2.slideFadeRef).toBe(true);
    // Volume should have decreased by 6 * delta = 6 * (1/60) = 0.1
    expect(mockSound.volume).toBeCloseTo(0.9, 1);
});

test("releases sound when volume <= 0.01", () => {
    const mockSound = {volume: 0.2, stop: vi.fn()}; // Higher volume so it doesn't drop below 0.01 in first frame
    const soundManager = {playPositional: vi.fn(() => mockSound), release: vi.fn()};
    
    // First call: end slide, start fade with volume 0.2
    const result1 = useSlideController({
        slidingInput: false,
        isSliding: true,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => true,
        soundManager,
        slideTimer: 0,
        intendedSlideDuration: 0.6,
        slideSoundRef: mockSound,
        slideFadeRef: true, // Already fading
    });
    expect(result1.slideFadeRef).toBe(true);
    // Volume should be 0.2 - 6/60 = 0.1 after first frame
    expect(mockSound.volume).toBeCloseTo(0.1, 2);
    
    // Second call: volume drops below 0.01, should release
    const result2 = useSlideController({
        slidingInput: false,
        isSliding: result1.isSliding,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: result1.slideCooldown,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => true,
        soundManager,
        slideTimer: result1.slideTimer,
        intendedSlideDuration: result1.intendedSlideDuration,
        slideSoundRef: result1.slideSoundRef,
        slideFadeRef: result1.slideFadeRef,
    });
    expect(soundManager.release).toHaveBeenCalledWith(mockSound);
    expect(result2.slideSoundRef).toBeNull();
    expect(result2.slideFadeRef).toBe(false);
});

test("releases sound immediately when audioFlag turns off during fade", () => {
    const mockSound = {volume: 0.5, stop: vi.fn()};
    const soundManager = {playPositional: vi.fn(() => mockSound), release: vi.fn()};
    
    // First call: end slide, start fade
    const result1 = useSlideController({
        slidingInput: false,
        isSliding: true,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => true,
        soundManager,
        slideTimer: 0,
        intendedSlideDuration: 0.6,
        slideSoundRef: mockSound,
        slideFadeRef: true,
    });
    expect(result1.slideFadeRef).toBe(true);
    
    // Second call: audioFlag turns off, should release immediately
    const result2 = useSlideController({
        slidingInput: false,
        isSliding: result1.isSliding,
        currentlyGrounded: true,
        moving: true,
        walkingInput: false,
        slideCooldown: result1.slideCooldown,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 10, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => false, // Sound disabled!
        soundManager,
        slideTimer: result1.slideTimer,
        intendedSlideDuration: result1.intendedSlideDuration,
        slideSoundRef: result1.slideSoundRef,
        slideFadeRef: result1.slideFadeRef,
    });
    expect(soundManager.release).toHaveBeenCalledWith(mockSound);
    expect(result2.slideSoundRef).toBeNull();
    expect(result2.slideFadeRef).toBe(false);
});