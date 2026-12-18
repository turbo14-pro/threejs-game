import {
    handleCollision,
    handleVictimKnockback,
    resolveSlideImpact,
    applyKnockback,
    playImpactSounds,
} from "./CollisionHandler.js";

describe("CollisionHandler", () => {
    const createMockBody = (vel = {x: 0, y: 0, z: 0}, pos = {x: 0, y: 2.5, z: 0}) => ({
        translation: vi.fn(() => pos),
        linvel: vi.fn(() => vel),
        setLinvel: vi.fn(),
        applyImpulse: vi.fn(),
    });

    const createMockEvent = (normal = {x: 1, y: 0, z: 0}, impulse = 1.0, contactPoint = {x: 0, y: 2.5, z: 0}) => ({
        type: "start",
        normal: vi.fn(() => normal),
        impulse: vi.fn(() => impulse),
        contactPoint: vi.fn(() => contactPoint),
    });

    const createDefaultParams = () => ({
        event: createMockEvent(),
        attacker: {
            id: "player-1",
            body: createMockBody({x: 20, y: 0, z: 0}),
            sliding: true,
            velocity: {x: 20, y: 0, z: 0},
            powerUp: null,
            playerGroupRef: {current: {}},
            slideStateRef: {isSliding: true, slideFadeRef: false},
        },
        victim: {
            id: "player-2",
            body: createMockBody({x: 0, y: 0, z: 0}),
            sliding: false,
            velocity: {x: 0, y: 0, z: 0},
            isBot: false,
            isTinCan: false,
            playerGroupRef: {current: {}},
            rigidBodyRef: {current: createMockBody()},
        },
        world: {},
        soundManager: {playPositional: vi.fn()},
        triggerRipple: vi.fn(),
        triggerSlideImpact: vi.fn(),
        addShockwave: vi.fn(),
        sendUpdate: vi.fn(),
        PLAYER_BASELINE: {
            knockback: {
                baseBlastPower: 250,
                baseUpwardPop: 15,
                speedUpwardPop: 20,
            },
        },
        getPowerUpEffect: vi.fn((cat, rarity, effect) => 1),
        applyBotKnockback: vi.fn(),
        damageBot: vi.fn(),
        impactTracker: new Set(),
    });

    test("handleCollision returns early for non-start events", () => {
        const params = {...createDefaultParams(), event: {...createDefaultParams().event, type: "end"}};
        const result = handleCollision(params);
        expect(result.attackerKnockback).toBe(false);
        expect(result.victimKnockback).toBe(false);
    });

    test("handleCollision returns early when both sliding or neither sliding", () => {
        // Both sliding
        let params = {...createDefaultParams(), victim: {...createDefaultParams().victim, sliding: true}};
        let result = handleCollision(params);
        expect(result.victimKnockback).toBe(false);

        // Neither sliding
        params = {...createDefaultParams(), attacker: {...createDefaultParams().attacker, sliding: false}};
        result = handleCollision(params);
        expect(result.victimKnockback).toBe(false);
    });

    test("handleCollision applies knockback to victim when attacker sliding", () => {
        const params = createDefaultParams();
        const result = handleCollision(params);
        expect(result.victimKnockback).toBe(true);
        expect(params.victim.body.setLinvel).toHaveBeenCalled();
    });

    test("handleCollision calculates knockback direction from contact normal", () => {
        const params = createDefaultParams();
        params.event = createMockEvent({x: 0.6, y: 0, z: 0.8}); // 45 degree
        handleCollision(params);

        const call = params.victim.body.setLinvel.mock.calls[0][0];
        // Knockback should be in direction of normal (horizontal)
        expect(Math.abs(call.x / call.z - 0.6 / 0.8)).toBeLessThan(0.1);
    });

    test("handleCollision applies upward pop", () => {
        const params = createDefaultParams();
        handleCollision(params);
        const call = params.victim.body.setLinvel.mock.calls[0][0];
        expect(call.y).toBeGreaterThan(0); // Upward pop
    });

    test("handleCollision triggers visual effects", () => {
        const params = createDefaultParams();
        handleCollision(params);
        expect(params.addShockwave).toHaveBeenCalled();
        expect(params.triggerRipple).toHaveBeenCalled();
        expect(params.triggerSlideImpact).toHaveBeenCalled();
    });

    test("handleCollision plays hit sound", () => {
        const params = createDefaultParams();
        handleCollision(params);
        expect(params.soundManager.playPositional).toHaveBeenCalledWith(
            "hit",
            params.attacker.playerGroupRef.current,
            expect.any(Number),
            5,
            1.0,
            50,
            false
        );
    });

    test("handleCollision sends network impact message", () => {
        const params = createDefaultParams();
        handleCollision(params);
        expect(params.sendUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
                type: "impact",
                victimId: "player-2",
                dir: expect.any(Array),
                slideMultiplier: 1,
            })
        );
    });

    test("handleCollision terminates slide on attacker", () => {
        const params = createDefaultParams();
        handleCollision(params);
        expect(params.attacker.slideStateRef.isSliding).toBe(false);
        expect(params.attacker.slideStateRef.slideFadeRef).toBe(true);
    });

    test("handleCollision applies slide power-up blast multiplier", () => {
        const params = createDefaultParams();
        params.attacker = {...params.attacker, powerUp: {category: "slide", rarity: "gold"}};
        params.getPowerUpEffect.mockReturnValue(2.0); // 2x blast power

        handleCollision(params);
        const call = params.victim.body.setLinvel.mock.calls[0][0];
        // Base blast power 250 * 2.0 = 500
        expect(Math.abs(call.x)).toBeGreaterThan(250);
    });

    test("handleCollision applies speed power-up knockback reduction", () => {
        const params = createDefaultParams();
        params.attacker = {...params.attacker, powerUp: {category: "speed", rarity: "gold"}};
        params.getPowerUpEffect.mockReturnValue(0.5); // 50% reduction

        handleCollision(params);
        const call = params.victim.body.setLinvel.mock.calls[0][0];
        // Should be reduced
        expect(Math.abs(call.x)).toBeLessThan(250);
    });

    test("handleCollision handles bot victim", () => {
        const params = createDefaultParams();
        params.victim = {...params.victim, isBot: true, id: "bot-1"};
        handleCollision(params);
        expect(params.applyBotKnockback).toHaveBeenCalledWith("bot-1", expect.any(Object), expect.any(Number));
        expect(params.damageBot).toHaveBeenCalledWith("bot-1", 10, "local");
    });

    test("handleCollision plays metal-hit sound for TinCan", () => {
        const params = createDefaultParams();
        params.victim = {...params.victim, isTinCan: true, id: "tinCan_1"};
        handleCollision(params);
        expect(params.soundManager.playPositional).toHaveBeenCalledWith(
            "metal-hit",
            expect.any(Object),
            expect.any(Number),
            10,
            1.0,
            50,
            false
        );
    });

    test("handleCollision deduplicates impacts via impactTracker", () => {
        const tracker = new Set();
        tracker.add("player-2");

        const params = {...createDefaultParams(), impactTracker: tracker};
        const result = handleCollision(params);
        expect(result.victimKnockback).toBe(false);
    });

    test("handleCollision ignores low horizontal impulse", () => {
        const params = createDefaultParams();
        params.event = createMockEvent({x: 0, y: 1, z: 0}); // Pure vertical
        const result = handleCollision(params);
        expect(result.victimKnockback).toBe(false);
    });

    // --- handleVictimKnockback tests ---

    test("handleVictimKnockback returns early when attacker not sliding", () => {
        const params = {
            event: createMockEvent(),
            attacker: {body: createMockBody({x: 10, y: 0, z: 0}), sliding: false},
            victim: {body: createMockBody(), rigidBodyRef: {current: createMockBody()}, playerGroupRef: {current: {}}},
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
        };
        const result = handleVictimKnockback(params);
        expect(result.victimKnockback).toBe(false);
    });

    test("handleVictimKnockback applies impulse to victim", () => {
        const victimBody = createMockBody();
        const victimRigidBody = createMockBody();
        const attackerBody = createMockBody({x: 20, y: 0, z: 0});

        const params = {
            event: createMockEvent(),
            attacker: {body: attackerBody, sliding: true, slideMultiplier: 1},
            victim: {body: victimBody, rigidBodyRef: {current: victimRigidBody}, playerGroupRef: {current: {}}},
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
        };

        const result = handleVictimKnockback(params);
        expect(result.victimKnockback).toBe(true);
        expect(victimRigidBody.applyImpulse).toHaveBeenCalled();
    });

    test("handleVictimKnockback blends attacker velocity with glance direction", () => {
        // Attacker at (0, 2.5, 0), victim at (10, 2.5, 5) - offset in both X and Z
        const victimBody = createMockBody({}, {x: 10, y: 2.5, z: 5});
        const victimRigidBody = createMockBody();
        const attackerBody = createMockBody({x: 20, y: 0, z: 0}, {x: 0, y: 2.5, z: 0});

        const params = {
            event: createMockEvent(),
            attacker: {body: attackerBody, sliding: true, slideMultiplier: 1},
            victim: {body: victimBody, rigidBodyRef: {current: victimRigidBody}, playerGroupRef: {current: {}}},
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
        };

        handleVictimKnockback(params);
        const impulse = victimRigidBody.applyImpulse.mock.calls[0][0];
        // Should have both X and Z components (blended)
        expect(impulse.x).not.toBe(0);
        expect(impulse.z).not.toBe(0);
    });

    test("handleVictimKnockback scales force by attacker speed", () => {
        const victimBody = createMockBody({}, {x: 10, y: 2.5, z: 0});
        const victimRigidBody = createMockBody();
        const attackerBody = createMockBody({x: 30, y: 0, z: 0}, {x: 0, y: 2.5, z: 0}); // Fast attacker

        const params = {
            event: createMockEvent(),
            attacker: {body: attackerBody, sliding: true, slideMultiplier: 1},
            victim: {body: victimBody, rigidBodyRef: {current: victimRigidBody}, playerGroupRef: {current: {}}},
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
        };

        handleVictimKnockback(params);
        const impulse = victimRigidBody.applyImpulse.mock.calls[0][0];
        const force = Math.hypot(impulse.x, impulse.z);
        // 30 * 800 = 24000, clamped to 50000
        expect(force).toBeGreaterThan(1000);
    });

    test("handleVictimKnockback applies minimum force", () => {
        const victimBody = createMockBody({}, {x: 10, y: 2.5, z: 0});
        const victimRigidBody = createMockBody();
        const attackerBody = createMockBody({x: 0.01, y: 0, z: 0}, {x: 0, y: 2.5, z: 0}); // Very slow

        const params = {
            event: createMockEvent(),
            attacker: {body: attackerBody, sliding: true, slideMultiplier: 1},
            victim: {body: victimBody, rigidBodyRef: {current: victimRigidBody}, playerGroupRef: {current: {}}},
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
        };

        handleVictimKnockback(params);
        const impulse = victimRigidBody.applyImpulse.mock.calls[0][0];
        const force = Math.hypot(impulse.x, impulse.z);
        // Minimum 25
        expect(force).toBeGreaterThanOrEqual(25);
    });

    test("handleVictimKnockback triggers ripple", () => {
        const params = {
            event: createMockEvent(),
            attacker: {body: createMockBody({x: 20, y: 0, z: 0}), sliding: true, slideMultiplier: 1},
            victim: {body: createMockBody(), rigidBodyRef: {current: createMockBody()}, playerGroupRef: {current: {}}},
            world: {},
            soundManager: {playPositional: vi.fn()},
            triggerRipple: vi.fn(),
        };

        handleVictimKnockback(params);
        expect(params.triggerRipple).toHaveBeenCalled();
    });

    // --- resolveSlideImpact tests ---

    test("resolveSlideImpact returns null for low horizontal impulse", () => {
        const event = createMockEvent({x: 0, y: 1, z: 0}, 1.0);
        const result = resolveSlideImpact({}, {}, event, {});
        expect(result).toBeNull();
    });

    test("resolveSlideImpact returns knockDir and contact info", () => {
        const event = createMockEvent({x: 1, y: 0, z: 0}, 2.0, {x: 5, y: 2.5, z: 0});
        const result = resolveSlideImpact({}, {}, event, {});

        expect(result).not.toBeNull();
        expect(result.knockDir).toEqual({x: 1, z: 0});
        expect(result.impulse).toBe(2.0);
        expect(result.contactPoint).toEqual({x: 5, y: 2.5, z: 0});
        expect(result.normal).toEqual({x: 1, y: 0, z: 0});
    });

    // --- applyKnockback tests ---

    test("applyKnockback applies velocity to victim body", () => {
        const victim = {body: createMockBody({x: 0, y: 0, z: 0})};
        const result = applyKnockback(victim, {x: 1, z: 0}, 250, 15, false, null);

        expect(result).toBe(true);
        expect(victim.body.setLinvel).toHaveBeenCalledWith({x: 250, y: 15, z: 0}, true);
    });

    test("applyKnockback calls applyBotKnockbackFn for bots", () => {
        const victim = {body: createMockBody({x: 0, y: 0, z: 0}), id: "bot-1"};
        const applyBotKnockbackFn = vi.fn();
        const result = applyKnockback(victim, {x: 1, z: 0}, 250, 15, true, applyBotKnockbackFn);

        expect(result).toBe(true);
        expect(applyBotKnockbackFn).toHaveBeenCalledWith("bot-1", {x: 1, z: 0}, 250);
    });

    test("applyKnockback returns false for invalid victim", () => {
        const result = applyKnockback(null, {x: 1, z: 0}, 250, 15, false, null);
        expect(result).toBe(false);

        const result2 = applyKnockback({body: null}, {x: 1, z: 0}, 250, 15, false, null);
        expect(result2).toBe(false);
    });

    // --- playImpactSounds tests ---

    test("playImpactSounds calls soundManager with computed volume", () => {
        const soundManager = {playPositional: vi.fn()};
        const playerGroupRef = {current: {}};

        playImpactSounds({}, {}, 40, soundManager, playerGroupRef);

        expect(soundManager.playPositional).toHaveBeenCalledWith(
            "hit",
            playerGroupRef.current,
            expect.any(Number),
            5,
            1.0,
            50,
            false
        );
    });

    test("playImpactSounds clamps volume", () => {
        const soundManager = {playPositional: vi.fn()};
        const playerGroupRef = {current: {}};

        // Very high speed
        playImpactSounds({}, {}, 1000, soundManager, playerGroupRef);
        const call = soundManager.playPositional.mock.calls[0];
        expect(call[2]).toBeLessThanOrEqual(1.5); // Max volume

        // Very low speed
        soundManager.playPositional.mockClear();
        playImpactSounds({}, {}, 1, soundManager, playerGroupRef);
        const call2 = soundManager.playPositional.mock.calls[0];
        expect(call2[2]).toBeGreaterThanOrEqual(0.3); // Min volume
    });

    test("playImpactSounds handles missing soundManager gracefully", () => {
        expect(() => playImpactSounds({}, {}, 40, null, {current: {}})).not.toThrow();
        expect(() => playImpactSounds({}, {}, 40, {playPositional: vi.fn()}, null)).not.toThrow();
    });
});
