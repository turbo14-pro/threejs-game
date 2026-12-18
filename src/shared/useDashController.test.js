import {useDashController} from "./useDashController.js";

test("returns isDashing=false when no dash input", () => {
    const result = useDashController({
        dashInput: false,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: () => {}},
        },
        playerGroupRef: {current: null},
        delta: 1 / 60,
        powerUp: null,
    });
    expect(result.isDashing).toBe(false);
    expect(result.activateDash).toBeDefined();
});

test("activates dash on rising edge with no cooldown and canUseDash", () => {
    const setDashBlur = vi.fn();
    const triggerRipple = vi.fn();
    const soundManager = {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))};

    const result = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur,
        triggerRipple,
        soundManager,
    });

    expect(result.isDashing).toBe(true);
    expect(result.activateDash).toBe(true);
    expect(setDashBlur).toHaveBeenCalledWith(true);
    expect(triggerRipple).toHaveBeenCalledWith(0.8);
    expect(soundManager.playPositional).toHaveBeenCalledWith("dash", {}, 1.0, 5, 1.0, 50, false);
});

test("does not activate dash when cooldown > 0", () => {
    const setDashBlur = vi.fn();
    const triggerRipple = vi.fn();
    const soundManager = {playPositional: vi.fn()};

    const result = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 1.0, // cooldown active
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur,
        triggerRipple,
        soundManager,
    });

    expect(result.isDashing).toBe(false);
    expect(result.activateDash).toBe(false);
    expect(setDashBlur).not.toHaveBeenCalled();
    expect(triggerRipple).not.toHaveBeenCalled();
    expect(soundManager.playPositional).not.toHaveBeenCalled();
});

test("does not activate dash when powerUp is not dash category", () => {
    const setDashBlur = vi.fn();
    const triggerRipple = vi.fn();
    const soundManager = {playPositional: vi.fn()};

    const result = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "speed", rarity: "bronze"},
        setDashBlur,
        triggerRipple,
        soundManager,
    });

    expect(result.isDashing).toBe(false);
    expect(result.activateDash).toBe(false);
    expect(setDashBlur).not.toHaveBeenCalled();
    expect(triggerRipple).not.toHaveBeenCalled();
    expect(soundManager.playPositional).not.toHaveBeenCalled();
});

test("calculates dash direction from camera rotation", () => {
    const result = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: Math.PI / 2, // 90 degrees
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    // At rotationY = PI/2, dashDir should be (-1, 0, 0) - pointing left
    expect(result.dashDir.x).toBeCloseTo(-1, 5);
    expect(result.dashDir.z).toBeCloseTo(0, 5);
});

test("returns targetRotationY for visual rotation lock", () => {
    const result = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: Math.PI / 4, // 45 degrees
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    // dashDir is calculated as (-sin, -cos), so atan2(-sin, -cos) = rotationY - PI (or rotationY + PI)
    // At PI/4: dashDir = (-√2/2, -√2/2), atan2 = -3π/4
    expect(result.targetRotationY).toBeCloseTo((-3 * Math.PI) / 4, 5);
});

test("snaps pre-dash velocity to zero horizontal", () => {
    const setLinvel = vi.fn();
    const result = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 10, y: 5, z: 10}), setLinvel},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    expect(setLinvel).toHaveBeenCalledWith({x: 0, y: 5, z: 0}, true);
});

test("triggers radial blur via setDashBlur", () => {
    const setDashBlur = vi.fn();
    const result = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur,
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    expect(setDashBlur).toHaveBeenCalledWith(true);
});

test("triggers ripple via triggerRipple", () => {
    const triggerRipple = vi.fn();
    const result = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple,
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    expect(triggerRipple).toHaveBeenCalledWith(0.8);
});

test("plays dash sound via soundManager", () => {
    const playPositional = vi.fn(() => ({volume: 1, stop: vi.fn()}));
    const soundManager = {playPositional};

    const result = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager,
    });

    expect(playPositional).toHaveBeenCalledWith("dash", {}, 1.0, 5, 1.0, 50, false);
});

// Batch 3: Dash timer + wall collision stop tests

test("ends dash when travel distance exceeds maxDistance", () => {
    const setDashBlur = vi.fn();
    const setDashBlurFalse = vi.fn();
    let callCount = 0;
    const setDashBlurMock = vi.fn((val) => {
        callCount++;
        if (callCount === 1) setDashBlur(val);
        else setDashBlurFalse(val);
    });

    // First call - activate dash
    const result1 = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: setDashBlurMock,
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    expect(result1.isDashing).toBe(true);

    // Second call - dash has traveled beyond maxDistance (bronze: maxDistance = 10 * 5 = 50)
    // Position at x=60, z=0, start was at 0,0 -> travelDistance = 60 > 50
    const result2 = useDashController({
        dashInput: false,
        prevDashInput: true,
        isDashing: true,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 60, y: 0, z: 0}),
                linvel: () => ({x: 150, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: setDashBlurMock,
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    expect(result2.isDashing).toBe(false);
    expect(result2.isDashingVisual).toBe(false);
    expect(result2.dashCooldown).toBeGreaterThan(0);
    expect(setDashBlurFalse).toHaveBeenCalledWith(false);
});

test("ends dash when horizontal speed drops (wall hit)", () => {
    const setDashBlur = vi.fn();
    const setDashBlurFalse = vi.fn();
    let callCount = 0;
    const setDashBlurMock = vi.fn((val) => {
        callCount++;
        if (callCount === 1) setDashBlur(val);
        else setDashBlurFalse(val);
    });

    // First call - activate dash
    const result1 = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: setDashBlurMock,
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    expect(result1.isDashing).toBe(true);

    // Second call - speed dropped below 10 (hit wall), travelDistance > 0.5
    const result2 = useDashController({
        dashInput: false,
        prevDashInput: true,
        isDashing: true,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 5, y: 0, z: 0}), linvel: () => ({x: 5, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: setDashBlurMock,
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    expect(result2.isDashing).toBe(false);
    expect(result2.isDashingVisual).toBe(false);
    expect(result2.dashCooldown).toBeGreaterThan(0);
    expect(setDashBlurFalse).toHaveBeenCalledWith(false);
});

test("sets dash cooldown on dash end", () => {
    const setDashBlur = vi.fn();
    const setDashBlurFalse = vi.fn();
    let callCount = 0;
    const setDashBlurMock = vi.fn((val) => {
        callCount++;
        if (callCount === 1) setDashBlur(val);
        else setDashBlurFalse(val);
    });

    // First call - activate dash
    const result1 = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: setDashBlurMock,
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    // Second call - end dash
    const result2 = useDashController({
        dashInput: false,
        prevDashInput: true,
        isDashing: true,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 60, y: 0, z: 0}),
                linvel: () => ({x: 150, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: setDashBlurMock,
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    // Bronze dash cooldown is 0.5s
    expect(result2.dashCooldown).toBeCloseTo(0.5, 1);
});

test("turns off radial blur on dash end", () => {
    const setDashBlur = vi.fn();
    const setDashBlurFalse = vi.fn();
    let callCount = 0;
    const setDashBlurMock = vi.fn((val) => {
        callCount++;
        if (callCount === 1) setDashBlur(val);
        else setDashBlurFalse(val);
    });

    // First call - activate dash
    const result1 = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: setDashBlurMock,
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    // Second call - end dash
    const result2 = useDashController({
        dashInput: false,
        prevDashInput: true,
        isDashing: true,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 60, y: 0, z: 0}),
                linvel: () => ({x: 150, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: setDashBlurMock,
        triggerRipple: vi.fn(),
        soundManager: {playPositional: vi.fn(() => ({volume: 1, stop: vi.fn()}))},
    });

    expect(setDashBlurFalse).toHaveBeenCalledWith(false);
});

test("starts dash sound fade-out on dash end", () => {
    const stopSound = vi.fn();
    const soundRef = {volume: 1, stop: stopSound};
    const playPositional = vi.fn(() => soundRef);
    const soundManager = {playPositional};

    // First call - activate dash
    const result1 = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager,
    });

    expect(result1.dashFadeRef).toBe(false);

    // Second call - end dash (pass state from result1)
    const result2 = useDashController({
        dashInput: false,
        prevDashInput: true,
        isDashing: true,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 60, y: 0, z: 0}),
                linvel: () => ({x: 150, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager,
        dashSoundRef: result1.dashSoundRef,
        dashFadeRef: result1.dashFadeRef,
        dashDir: result1.dashDir,
        dashStartPos: result1.dashStartPos,
        isDashingVisual: result1.isDashingVisual,
    });

    expect(result2.dashFadeRef).toBe(true);
});

test("fades out dash sound volume over time", () => {
    const stopSound = vi.fn();
    const soundRef = {volume: 1, stop: stopSound};
    const playPositional = vi.fn(() => soundRef);
    const soundManager = {playPositional};

    // First call - activate dash
    const result1 = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager,
    });

    // Second call - end dash (starts fade)
    const result2 = useDashController({
        dashInput: false,
        prevDashInput: true,
        isDashing: true,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 60, y: 0, z: 0}),
                linvel: () => ({x: 150, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager,
        dashSoundRef: result1.dashSoundRef,
        dashFadeRef: result1.dashFadeRef,
        dashDir: result1.dashDir,
        dashStartPos: result1.dashStartPos,
        isDashingVisual: result1.isDashingVisual,
    });

    expect(result2.dashFadeRef).toBe(true);

    // Third call - fade continues (delta = 1/60, fade rate = 5 per second)
    // volume should decrease by 5 * (1/60) = 0.0833
    const result3 = useDashController({
        dashInput: false,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0.5,
        rotationY: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 60, y: 0, z: 0}),
                linvel: () => ({x: 150, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager,
        dashSoundRef: result2.dashSoundRef,
        dashFadeRef: result2.dashFadeRef,
        dashDir: result2.dashDir,
        dashStartPos: result2.dashStartPos,
        isDashingVisual: result2.isDashingVisual,
    });

    expect(soundRef.volume).toBeLessThan(1);
    expect(soundRef.volume).toBeGreaterThan(0);
});

test("stops dash sound when volume reaches 0", () => {
    const stopSound = vi.fn();
    const soundRef = {volume: 0.01, stop: stopSound}; // Very low volume
    const playPositional = vi.fn(() => soundRef);
    const soundManager = {playPositional};

    // First call - activate dash
    const result1 = useDashController({
        dashInput: true,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager,
    });

    // Second call - end dash (starts fade)
    const result2 = useDashController({
        dashInput: false,
        prevDashInput: true,
        isDashing: true,
        dashCooldown: 0,
        rotationY: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 60, y: 0, z: 0}),
                linvel: () => ({x: 150, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager,
        dashSoundRef: result1.dashSoundRef,
        dashFadeRef: result1.dashFadeRef,
        dashDir: result1.dashDir,
        dashStartPos: result1.dashStartPos,
        isDashingVisual: result1.isDashingVisual,
    });

    // Third call - fade completes (volume goes to 0)
    const result3 = useDashController({
        dashInput: false,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 0.5,
        rotationY: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 60, y: 0, z: 0}),
                linvel: () => ({x: 150, y: 0, z: 0}),
                setLinvel: vi.fn(),
            },
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: {category: "dash", rarity: "bronze"},
        setDashBlur: vi.fn(),
        triggerRipple: vi.fn(),
        soundManager,
        dashSoundRef: result2.dashSoundRef,
        dashFadeRef: result2.dashFadeRef,
        dashDir: result2.dashDir,
        dashStartPos: result2.dashStartPos,
        isDashingVisual: result2.isDashingVisual,
    });

    expect(stopSound).toHaveBeenCalled();
    expect(result3.dashSoundRef).toBeNull();
    expect(result3.dashFadeRef).toBe(false);
});

test("decays dash cooldown per frame", () => {
    const result1 = useDashController({
        dashInput: false,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: 1.0,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
    });

    expect(result1.dashCooldown).toBeCloseTo(1.0 - 1 / 60, 5);

    const result2 = useDashController({
        dashInput: false,
        prevDashInput: false,
        isDashing: false,
        dashCooldown: result1.dashCooldown,
        rotationY: 0,
        rigidBodyRef: {
            current: {translation: () => ({x: 0, y: 0, z: 0}), linvel: () => ({x: 0, y: 0, z: 0}), setLinvel: vi.fn()},
        },
        playerGroupRef: {current: {}},
        delta: 1 / 60,
        powerUp: null,
    });

    expect(result2.dashCooldown).toBeCloseTo(1.0 - 2 / 60, 5);
});
