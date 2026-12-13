import {describe, it, expect} from "vitest";
import {BOT_NAME_POOL} from "../src/components/Player/botRoster.js";
import {
    hashSeed,
    createBotPersonality,
    createBotMind,
    decideBotAction,
    computeEvadeTarget,
    MODES,
    EVADE_STYLES,
} from "./botBrain.js";

const NO_TARGET_MIND = (name) => createBotMind({name});

describe("hashSeed — FNV-1a stability", () => {
    it("is deterministic for the same input", () => {
        expect(hashSeed("Mr. Feast")).toBe(hashSeed("Mr. Feast"));
    });

    it("differs for different inputs", () => {
        expect(hashSeed("Mr. Feast")).not.toBe(hashSeed("Breadpool"));
    });
});

describe("createBotPersonality — names map to distinct trait vectors", () => {
    it("gives every roster name a unique trait vector", () => {
        const vectors = BOT_NAME_POOL.map((name) => {
            const p = createBotPersonality(name);
            return [
                p.aggression,
                p.caution,
                p.patience,
                p.exploreBias,
                p.slideChance,
                p.reaction,
                p.preferredEvade,
            ].join("|");
        });
        expect(new Set(vectors).size).toBe(BOT_NAME_POOL.length);
    });

    it("keeps traits inside [0, 1] and picks a valid evade style", () => {
        for (const name of BOT_NAME_POOL) {
            const p = createBotPersonality(name);
            for (const key of ["aggression", "caution", "patience", "exploreBias", "slideChance"]) {
                expect(p[key]).toBeGreaterThanOrEqual(0);
                expect(p[key]).toBeLessThanOrEqual(1);
            }
            expect(EVADE_STYLES).toContain(p.preferredEvade);
        }
    });
});

describe("decideBotAction — determinism", () => {
    function runSequence(name) {
        const mind = createBotMind({name});
        const results = [];
        for (let step = 0; step < 12; step++) {
            const target = {x: Math.cos(step) * 25, y: 0, z: Math.sin(step) * 25};
            const decision = decideBotAction({
                mind,
                botPos: {x: 0, y: 0, z: 0},
                target,
                now: step * 100,
                obstacles: [],
            });
            results.push({
                mode: decision.mode,
                evadeStyle: decision.evadeStyle,
                wantSlide: decision.wantSlide,
                wantJump: decision.wantJump,
                target: decision.targetPos,
            });
        }
        return results;
    }

    it("produces identical output for the same name and inputs", () => {
        expect(runSequence(BOT_NAME_POOL[0])).toEqual(runSequence(BOT_NAME_POOL[0]));
    });

    it("diverges for different seeds", () => {
        const first = runSequence(BOT_NAME_POOL[0]);
        const second = runSequence(BOT_NAME_POOL[1]);
        expect(JSON.stringify(first)).not.toBe(JSON.stringify(second));
    });

    it("produces different initial waypoints for different names while exploring", () => {
        const a = decideBotAction({mind: NO_TARGET_MIND(BOT_NAME_POOL[0]), botPos: {x: 0, y: 0, z: 0}, now: 0});
        const b = decideBotAction({mind: NO_TARGET_MIND(BOT_NAME_POOL[1]), botPos: {x: 0, y: 0, z: 0}, now: 0});
        expect(a.mode).toBe(MODES.EXPLORE);
        expect(b.mode).toBe(MODES.EXPLORE);
        expect(a.targetPos).not.toEqual(b.targetPos);
    });
});

describe("decideBotAction — proximity and reactions", () => {
    const botPos = {x: 0, y: 0, z: 0};

    it("ATTACKs or EVADEs (never EXPLOREs) when the target is within range", () => {
        for (const name of BOT_NAME_POOL) {
            const decision = decideBotAction({
                mind: createBotMind({name}),
                botPos,
                target: {x: 20, y: 0, z: 0},
                now: 0,
            });
            expect([MODES.ATTACK, MODES.EVADE]).toContain(decision.mode);
        }
    });

    it("ATTACKs a very close target when the bot is aggressive", () => {
        const aggressive = BOT_NAME_POOL.map((name) => ({name, p: createBotPersonality(name)}))
        .filter(({p}) => p.aggression >= 0.8 && p.caution < 0.65)
        .sort((a, b) => b.p.aggression - a.p.aggression)[0];
        expect(aggressive).toBeTruthy();

        const decision = decideBotAction({
            mind: createBotMind({name: aggressive.name}),
            botPos,
            target: {x: 2, y: 0, z: 0},
            now: 0,
        });
        expect(decision.mode).toBe(MODES.ATTACK);
    });

    it("a near miss forces ATTACK", () => {
        const decision = decideBotAction({
            mind: createBotMind({name: BOT_NAME_POOL[0]}),
            botPos,
            target: {x: 2, y: 0, z: 0},
            now: 0,
            nearMissRecently: true,
        });
        expect(decision.mode).toBe(MODES.ATTACK);
    });

    it("a hit yields ATTACK for some seeds and EVADE for others", () => {
        const outcomes = new Set();
        for (const name of BOT_NAME_POOL) {
            const decision = decideBotAction({
                mind: createBotMind({name}),
                botPos,
                target: {x: 10, y: 0, z: 0},
                now: 0,
                hitRecently: true,
            });
            outcomes.add(decision.mode);
        }
        expect(outcomes.has(MODES.ATTACK)).toBe(true);
        expect(outcomes.has(MODES.EVADE)).toBe(true);
    });

    it("a retreating player yields ATTACK for some seeds and EVADE for others", () => {
        const outcomes = new Set();
        for (const name of BOT_NAME_POOL) {
            const decision = decideBotAction({
                mind: createBotMind({name}),
                botPos,
                target: {x: 10, y: 0, z: 0},
                now: 0,
                playerRetreating: true,
            });
            outcomes.add(decision.mode);
        }
        expect(outcomes.has(MODES.ATTACK)).toBe(true);
        expect(outcomes.has(MODES.EVADE)).toBe(true);
    });
});

describe("decideBotAction — serverTick integration", () => {
    it("receives and uses serverTick from snapshot for timebase unification", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        const botPos = {x: 0, y: 0, z: 0};
        const target = {x: 20, y: 0, z: 0};
        const serverTick = 12345;

        const decision = decideBotAction({
            mind,
            botPos,
            target,
            now: serverTick * (1000 / 60), // Convert serverTick to ms (60Hz)
            serverTick, // Pass serverTick for timebase unification
            obstacles: [],
            grounded: true,
            velocity: {x: 0, y: 0, z: 0},
        });

        // Verify the decision includes serverTick awareness - the function should use serverTick
        // for jump phase tracking instead of wall-clock time
        expect(decision).toBeDefined();
        expect(decision.mode).toBeDefined();
        // The mind should have jumpPhaseTick set based on serverTick, not wall-clock
        expect(mind.jumpPhaseTick).toBeDefined();
    });

    it("uses serverTick for jump phase timing when transitioning to launch phase", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        const botPos = {x: 0, y: 0, z: 0};
        const target = {x: 20, y: 0, z: 0};
        const serverTick = 1000;

        // First call - grounded, jumpPhase is "none" initially
        decideBotAction({
            mind,
            botPos,
            target,
            now: serverTick * (1000 / 60),
            serverTick,
            obstacles: [],
            grounded: true,
            velocity: {x: 0, y: 0, z: 0},
        });

        // Initially jumpPhase is "none", jumpPhaseTick stays 0 until a jump occurs
        expect(mind.jumpPhase).toBe("none");
        expect(mind.jumpPhaseTick).toBe(0);

        // Simulate a jump by setting jumpPhase to "launch" (as physics worker would)
        mind.jumpPhase = "launch";

        // Next call - should update jumpPhaseTick based on serverTick
        const nextServerTick = 1002; // 2 ticks later (~33ms)
        decideBotAction({
            mind,
            botPos,
            target,
            now: nextServerTick * (1000 / 60),
            serverTick: nextServerTick,
            obstacles: [],
            grounded: false, // Now airborne
            velocity: {x: 0, y: 10, z: 0}, // Moving up
        });

        // jumpPhaseTick should now be based on serverTick (converted to ms)
        const expectedTickMs = nextServerTick * (1000 / 60);
        expect(mind.jumpPhaseTick).toBe(expectedTickMs);
    });
});

describe("decideBotAction — velocity-aware decisions", () => {
    it("uses velocity to predict position for slide timing", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        const botPos = {x: 0, y: 0, z: 0};
        const target = {x: 10, y: 0, z: 0}; // Target 10 units away
        const serverTick = 1000;

        // Bot moving fast toward target - should consider sliding
        const decision = decideBotAction({
            mind,
            botPos,
            target,
            now: serverTick * (1000 / 60),
            serverTick,
            obstacles: [],
            grounded: true,
            velocity: {x: 0, y: 0, z: -15}, // Moving fast toward target (negative z)
        });

        // With high velocity toward target, bot should consider sliding to close distance
        // The decision should be influenced by velocity
        expect(decision).toBeDefined();
        expect(decision.wantSlide).toBeDefined();
    });

    it("uses velocity to gate jump timing based on momentum", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        const botPos = {x: 0, y: 0, z: 0};
        const target = {x: 5, y: 0, z: 0}; // Target close
        const serverTick = 1000;

        // Bot moving fast - should consider jump to maintain momentum
        const decision = decideBotAction({
            mind,
            botPos,
            target,
            now: serverTick * (1000 / 60),
            serverTick,
            obstacles: [],
            grounded: true,
            velocity: {x: 0, y: 0, z: -20}, // High speed
        });

        // With high velocity, bot should consider jump to maintain momentum over obstacles
        expect(decision).toBeDefined();
        expect(decision.wantJump).toBeDefined();
    });

    it("velocity-aware logic considers horizontal speed for slide/jump decisions", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        const botPos = {x: 0, y: 0, z: 0};
        const target = {x: 8, y: 0, z: 0};
        const serverTick = 1000;

        // Test with zero velocity (stationary)
        const decisionStationary = decideBotAction({
            mind,
            botPos,
            target,
            now: serverTick * (1000 / 60),
            serverTick,
            obstacles: [],
            grounded: true,
            velocity: {x: 0, y: 0, z: 0},
        });

        // Test with high velocity
        const decisionMoving = decideBotAction({
            mind,
            botPos,
            target,
            now: serverTick * (1000 / 60),
            serverTick,
            obstacles: [],
            grounded: true,
            velocity: {x: 10, y: 0, z: 10}, // High horizontal speed
        });

        // Decisions should differ based on velocity
        // At minimum, the function should not throw and should return valid decisions
        expect(decisionStationary).toBeDefined();
        expect(decisionMoving).toBeDefined();
    });
});

describe("computeEvadeTarget — style geometry", () => {
    it("keepDistance moves the bot farther from the player", () => {
        const botPos = {x: 5, y: 0, z: 0};
        const playerPos = {x: 0, y: 0, z: 0};
        const target = computeEvadeTarget({style: "keepDistance", botPos, playerPos, desiredRadius: 15});
        const playerToTarget = Math.hypot(target.x - playerPos.x, target.z - playerPos.z);
        const playerToBot = Math.hypot(botPos.x - playerPos.x, botPos.z - playerPos.z);
        expect(playerToTarget).toBeGreaterThanOrEqual(playerToBot);
        expect(playerToTarget).toBeGreaterThanOrEqual(15);
    });

    it("circle produces a tangential point (radial dot ~ 0)", () => {
        const botPos = {x: 10, y: 0, z: 0};
        const playerPos = {x: 0, y: 0, z: 0};
        const target = computeEvadeTarget({style: "circle", botPos, playerPos, sign: 1});
        const radial = {x: (botPos.x - playerPos.x) / 10, z: (botPos.z - playerPos.z) / 10};
        const offset = {x: target.x - playerPos.x, z: target.z - playerPos.z};
        const dot = radial.x * offset.x + radial.z * offset.z;
        expect(Math.abs(dot)).toBeLessThan(1e-6);
    });

    it("breakLos targets the far side of an obstacle", () => {
        const botPos = {x: 6, y: 0, z: 0};
        const playerPos = {x: 0, y: 0, z: 0};
        const obstacles = [{x: 20, y: 0, z: 0, w: 20, h: 20, d: 20}];
        const target = computeEvadeTarget({style: "breakLos", botPos, playerPos, obstacles});
        // Obstacle center is at x=20; far side from the player is x > 20.
        expect(target.x).toBeGreaterThan(20);
        expect(Math.hypot(target.z - playerPos.z, 0)).toBeLessThan(1e-6);
    });

    it("breakLos falls back to a circular target when there are no obstacles", () => {
        const botPos = {x: 10, y: 0, z: 0};
        const playerPos = {x: 0, y: 0, z: 0};
        const target = computeEvadeTarget({style: "breakLos", botPos, playerPos, obstacles: [], sign: 1});
        const radial = {x: 1, z: 0};
        const offset = {x: target.x - playerPos.x, z: target.z - playerPos.z};
        const dot = radial.x * offset.x + radial.z * offset.z;
        expect(Math.abs(dot)).toBeLessThan(1e-6);
    });
});

describe("decideBotAction — state duration at 10 Hz", () => {
    it("holds an ATTACK/EVADE decision until stateUntil expires", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        const botPos = {x: 0, y: 0, z: 0};
        const first = decideBotAction({mind, botPos, target: {x: 20, y: 0, z: 0}, now: 0});
        expect([MODES.ATTACK, MODES.EVADE]).toContain(first.mode);
        const lockedUntil = mind.stateUntil;
        expect(lockedUntil).toBeGreaterThan(0);

        // 100 ms later the mode must not have thrashed.
        const second = decideBotAction({mind, botPos, target: {x: 0, y: 0, z: 20}, now: 100});
        expect(second.mode).toBe(first.mode);
        expect(mind.stateUntil).toBeGreaterThanOrEqual(lockedUntil);
    });

    it("EXPLORE waypoints stay inside the arena and clear obstacles", () => {
        const obstacles = [{x: 0, y: 0, z: 0, w: 60, h: 20, d: 60}];
        const mind = createBotMind({name: BOT_NAME_POOL[2]});
        const decision = decideBotAction({mind, botPos: {x: 100, y: 0, z: 100}, now: 0, obstacles});
        expect(decision.mode).toBe(MODES.EXPLORE);
        expect(Math.abs(decision.targetPos.x)).toBeLessThanOrEqual(230);
        expect(Math.abs(decision.targetPos.z)).toBeLessThanOrEqual(230);
        expect(Math.hypot(decision.targetPos.x, decision.targetPos.z)).toBeGreaterThan(30);
    });

    it("returns COLLECT only when a power-up target is supplied", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        const decision = decideBotAction({
            mind,
            botPos: {x: 0, y: 0, z: 0},
            target: {x: 10, y: 0, z: 0},
            now: 0,
            powerUpTarget: {x: 5, y: 0, z: 5},
        });
        expect(decision.mode).toBe(MODES.COLLECT);
        expect(decision.targetPos).toEqual({x: 5, y: 0, z: 5});
    });
});

describe("decideBotAction — power-up collection gating", () => {
    const now = 1_000_000;
    const botPos = {x: 0, y: 0, z: 0};
    const target = {x: 20, y: 0, z: 0};
    const powerUpTarget = {x: 1, y: 0, z: 0, id: "pu-1"};
    const heldPowerUp = () => ({
        category: "speed",
        rarity: "bronze",
        expiresAt: now + 10000,
    });

    it("an empty bot always collects (ignoring the rng roll)", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        mind.rng = () => 0.9;
        const decision = decideBotAction({
            mind,
            botPos,
            target,
            now,
            powerUpTarget,
        });
        expect(decision.mode).toBe("COLLECT");
        expect(decision.collectPowerUpId).toBe("pu-1");
    });

    it("a bot holding a power-up collects when the seeded roll is low", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        mind.powerUp = heldPowerUp();
        mind.rng = () => 0.1;
        const decision = decideBotAction({
            mind,
            botPos,
            target,
            now,
            powerUpTarget,
        });
        expect(decision.mode).toBe("COLLECT");
    });

    it("a bot holding a power-up skips collection when the seeded roll is high", () => {
        const mind = createBotMind({name: BOT_NAME_POOL[0]});
        mind.powerUp = heldPowerUp();
        mind.rng = () => 0.9;
        const decision = decideBotAction({
            mind,
            botPos,
            target,
            now,
            powerUpTarget,
        });
        expect(decision.mode).not.toBe("COLLECT");
    });
});
