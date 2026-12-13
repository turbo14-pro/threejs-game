/**
 * Bot brain — pure, deterministic decision layer for server-side bots.
 *
 * No React/DOM/Three imports. The caller owns the clock: pass `now` on every
 * call. Randomness lives in a seeded PRNG stored on the mind so two runs with
 * the same name and the same inputs produce identical decisions.
 *
 * The brain only decides *where* to go and *what* to do. Movement itself is
 * still produced by computeBotSteering(); the server feeds the returned
 * targetPos into that function and then overrides slide/jump from this output.
 */

export const ARENA_HALF = 230;
export const PROXIMITY_RANGE = 30;
export const CLOSE_RANGE = 8;
export const ATTACK_SLIDE_RANGE = 12;
export const ATTACK_JUMP_RANGE = 15;
export const DISENGAGE_RANGE = 45;
export const NEAR_MISS_RADIUS = 4;
export const OBSTACLE_CLEARANCE = 6;

export const EVADE_STYLES = Object.freeze(["keepDistance", "circle", "breakLos"]);
export const MODES = Object.freeze({
    EXPLORE: "EXPLORE",
    ATTACK: "ATTACK",
    EVADE: "EVADE",
    COLLECT: "COLLECT",
});

const ATTACK_BASE_MS = 900;
const ATTACK_SPAN_MS = 900;
const EVADE_BASE_MS = 1200;
const EVADE_SPAN_MS = 1200;
const EXPLORE_BASE_MS = 1800;
const EXPLORE_SPAN_MS = 2400;
const SLIDE_COOLDOWN_MS = 1200;
const NEAR_MISS_HOLD_MS = 400;
const WAYPOINT_REACHED = 6;
const EVADE_RADIUS_MIN = 12;
const EVADE_RADIUS_MAX = 18;
const PREFERRED_EVADE_WEIGHT = 0.7;

function clamp01(value) {
    return Math.min(1, Math.max(0, value));
}

function round3(value) {
    return Math.round(value * 1000) / 1000;
}

function unitFromHash(hash) {
    return hash / 4294967295;
}

function distanceBetween(a, b) {
    if (!a || !b) return Infinity;
    return Math.hypot(a.x - b.x, a.z - b.z);
}

function normalize2(x, z) {
    const len = Math.hypot(x, z);
    if (len < 1e-6) return {x: 0, z: 0, len: 0};
    return {x: x / len, z: z / len, len};
}

function toPoint(pos, fallback) {
    if (!pos) return fallback ? {x: fallback.x, y: fallback.y ?? 0, z: fallback.z} : null;
    return {
        x: pos.x,
        y: Number.isFinite(pos.y) ? pos.y : fallback?.y ?? 0,
        z: pos.z,
    };
}

/**
 * Stable string → 32-bit hash (FNV-1a). Deterministic across processes.
 */
export function hashSeed(text) {
    const label = String(text ?? "");
    let hash = 2166136261;
    for (let i = 0; i < label.length; i++) {
        hash ^= label.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

/**
 * Seeded PRNG (mulberry32). Returns a function yielding [0, 1).
 */
function createRng(seed) {
    let state = seed >>> 0;
    return function next() {
        state = (state + 0x6d2b79f5) | 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function ensureRng(mind) {
    if (!mind.rng) {
        // XOR with a constant so a name hashing to 0 still gets a usable seed.
        mind.rng = createRng(hashSeed(`${mind.name}#rng`) ^ 0x9e3779b9);
    }
    return mind.rng;
}

/**
 * Derives a deterministic trait vector from a bot's name. Different names
 * produce different vectors (and therefore different behaviour).
 */
export function createBotPersonality(name) {
    const label = String(name ?? "");
    const a = unitFromHash(hashSeed(label));
    const b = unitFromHash(hashSeed(`${label}#2`));
    const c = unitFromHash(hashSeed(`${label}#3`));
    const d = unitFromHash(hashSeed(`${label}#4`));
    const e = unitFromHash(hashSeed(`${label}#5`));
    const evadeRoll = unitFromHash(hashSeed(`${label}#evade`));
    const preferredEvade = EVADE_STYLES[Math.min(EVADE_STYLES.length - 1, Math.floor(evadeRoll * EVADE_STYLES.length))];

    return Object.freeze({
        seed: label,
        aggression: round3(clamp01(0.25 + a * 0.75)),
        caution: round3(clamp01(0.15 + c * 0.8)),
        patience: round3(clamp01(0.35 + b * 0.9)),
        exploreBias: round3(clamp01(0.2 + d * 0.8)),
        slideChance: round3(clamp01(0.3 + e * 0.6)),
        reaction: round3(0.12 + c * 0.25),
        preferredEvade,
    });
}

/**
 * Creates the mutable state a bot carries between ticks.
 */
export function createBotMind({name = "bot"} = {}) {
    const personality = createBotPersonality(name);
    return {
        name: personality.seed,
        personality,
        mode: MODES.EXPLORE,
        stateUntil: 0,
        waypoint: null,
        waypointUntil: 0,
        evadeStyle: null,
        evadeUntil: 0,
        evadeSign: 1,
        evadeRadius: 15,
        lastSlideAt: 0,
        rng: null,
        powerUp: null, // { category, rarity, expiresAt } when bot has a power-up
        // Animation state for snapshot
        jumpPhase: "none", // "none" | "launch" | "air" | "doublejump" | "land"
        jumpPhaseTick: 0,
        jumpCount: 0,
        // Slide state tracking (latch + cooldown, mirrors client BotBrain)
        _sliding: false,
        _nextSlide: 0,
        // Rising-edge trackers so a sustained hit/near-miss doesn't re-trigger.
        _nearMissActive: false,
        _hitActive: false,
    };
}

function attackBias(personality) {
    const total = personality.aggression + personality.caution;
    return total <= 0 ? 0.5 : clamp01(personality.aggression / total);
}

function isInsideObstacleClearance(x, z, obstacles) {
    for (const obstacle of obstacles) {
        if (!Number.isFinite(obstacle?.x) || !Number.isFinite(obstacle?.z)) continue;
        const clearance = Math.hypot(obstacle.w || 0, obstacle.d || 0) / 2 + OBSTACLE_CLEARANCE;
        if (Math.hypot(x - obstacle.x, z - obstacle.z) < clearance) return true;
    }
    return false;
}

function pickWaypoint(botPos, obstacles, rng, otherBots = []) {
    for (let attempt = 0; attempt < 24; attempt++) {
        const x = (rng() * 2 - 1) * ARENA_HALF;
        const z = (rng() * 2 - 1) * ARENA_HALF;
        if (!isInsideObstacleClearance(x, z, obstacles)) {
            // Check distance from other bots to avoid clustering
            let tooClose = false;
            for (const other of otherBots) {
                if (!other || !other.pos) continue;
                const dx = x - other.pos.x;
                const dz = z - other.pos.z;
                if (Math.hypot(dx, dz) < 15) {
                    // Minimum 15 units between waypoints
                    tooClose = true;
                    break;
                }
            }
            if (!tooClose) {
                return {x, y: botPos?.y ?? 0, z};
            }
        }
    }
    // Fallback: just pick a valid spot even if near other bots
    for (let attempt = 0; attempt < 24; attempt++) {
        const x = (rng() * 2 - 1) * ARENA_HALF;
        const z = (rng() * 2 - 1) * ARENA_HALF;
        if (!isInsideObstacleClearance(x, z, obstacles)) {
            return {x, y: botPos?.y ?? 0, z};
        }
    }
    return {x: 0, y: botPos?.y ?? 0, z: 0};
}

function pickEvadeStyle(mind, rng) {
    if (rng() < PREFERRED_EVADE_WEIGHT) return mind.personality.preferredEvade;
    const index = Math.min(EVADE_STYLES.length - 1, Math.floor(rng() * EVADE_STYLES.length));
    return EVADE_STYLES[index];
}

function pickEvadeRadius(rng) {
    return EVADE_RADIUS_MIN + rng() * (EVADE_RADIUS_MAX - EVADE_RADIUS_MIN);
}

function pickBreakLosObstacle(botPos, obstacles) {
    let nearest = null;
    let nearestDist = Infinity;
    for (const obstacle of obstacles) {
        if (!Number.isFinite(obstacle?.x) || !Number.isFinite(obstacle?.z)) continue;
        const dist = Math.hypot(obstacle.x - botPos.x, obstacle.z - botPos.z);
        if (dist < nearestDist) {
            nearestDist = dist;
            nearest = obstacle;
        }
    }
    return nearest;
}

/**
 * Computes the world-space point that implements an evade style.
 *
 * - keepDistance: a point radially away from the player at the desired radius
 *   (never closer than the bot already is).
 * - circle: a point tangential to the player (radial dot product ≈ 0), so the
 *   bot strafes around them.
 * - breakLos: the far side of the nearest obstacle relative to the player, or
 *   circle when there is no obstacle to hide behind.
 */
export function computeEvadeTarget({
    style,
    botPos,
    playerPos,
    obstacles = [],
    desiredRadius = 15,
    sign = 1,
    otherBots = [],
} = {}) {
    if (!botPos || !playerPos) return null;

    const offset = {x: botPos.x - playerPos.x, z: botPos.z - playerPos.z};
    const radial = normalize2(offset.x, offset.z);
    const y = Number.isFinite(botPos.y) ? botPos.y : 0;

    let targetPos = null;

    if (style === "keepDistance") {
        const radius = Math.max(desiredRadius, radial.len + 1.5);
        const awayX = radial.len > 1e-6 ? radial.x : 1;
        const awayZ = radial.len > 1e-6 ? radial.z : 0;
        targetPos = {
            x: playerPos.x + awayX * radius,
            y,
            z: playerPos.z + awayZ * radius,
        };
    } else if (style === "circle") {
        const radius = radial.len > 1e-6 ? radial.len : desiredRadius;
        const radialX = radial.len > 1e-6 ? radial.x : 1;
        const radialZ = radial.len > 1e-6 ? radial.z : 0;
        const tangentX = -radialZ * sign;
        const tangentZ = radialX * sign;
        targetPos = {
            x: playerPos.x + tangentX * radius,
            y,
            z: playerPos.z + tangentZ * radius,
        };
    } else {
        const obstacle = pickBreakLosObstacle(botPos, obstacles);
        if (obstacle) {
            const toObstacle = normalize2(obstacle.x - playerPos.x, obstacle.z - playerPos.z);
            const reach = Math.max(obstacle.w || 0, obstacle.d || 0) / 2 + 2;
            const dirX = toObstacle.len > 1e-6 ? toObstacle.x : 0;
            const dirZ = toObstacle.len > 1e-6 ? toObstacle.z : 1;
            targetPos = {
                x: obstacle.x + dirX * reach,
                y,
                z: obstacle.z + dirZ * reach,
            };
        } else {
            // No obstacle to hide behind — circle instead.
            return computeEvadeTarget({style: "circle", botPos, playerPos, desiredRadius, sign, otherBots});
        }
    }

    // Apply bot-to-bot separation to the evade target
    if (targetPos && otherBots.length > 0) {
        const SEPARATION_RADIUS = 10;
        const SEPARATION_WEIGHT = 2.0;
        let sepX = 0;
        let sepZ = 0;
        for (const other of otherBots) {
            if (!other || !other.pos) continue;
            const dx = targetPos.x - other.pos.x;
            const dz = targetPos.z - other.pos.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0 && dist < SEPARATION_RADIUS) {
                const push = ((SEPARATION_RADIUS - dist) / SEPARATION_RADIUS) * SEPARATION_WEIGHT;
                sepX += (dx / dist) * push;
                sepZ += (dz / dist) * push;
            }
        }
        targetPos.x += sepX;
        targetPos.z += sepZ;
    }

    return targetPos;
}

function enterAttack(mind, now) {
    const duration = Math.round(ATTACK_BASE_MS + mind.personality.patience * ATTACK_SPAN_MS);
    mind.mode = MODES.ATTACK;
    mind.stateUntil = now + duration;
    mind.evadeStyle = null;
}

function resolveAttack(mind, botPos, target, now, rng, velocity = {x: 0, y: 0, z: 0}) {
    const dist = distanceBetween(botPos, target);
    let wantSlide = false;
    let wantJump = false;

    // Calculate horizontal speed for velocity-aware decisions
    const hSpeed = Math.hypot(velocity.x, velocity.z);

    // Slide tackle with latch/cooldown (mirrors client BotBrain)
    // Latch the slide so it holds through the strike window
    // Velocity-aware: more likely to slide when moving fast toward target
    if (!mind._sliding) {
        if (dist <= ATTACK_SLIDE_RANGE && now >= mind._nextSlide) {
            // Velocity-aware slide chance: higher when moving fast
            const velocityBoost = Math.min(hSpeed / 20, 0.5); // Up to 50% boost at 20+ speed
            const slideChance = mind.personality.slideChance + velocityBoost;
            if (rng() < slideChance) {
                mind._sliding = true;
                mind._nextSlide = now + SLIDE_COOLDOWN_MS;
                mind.lastSlideAt = now;
            }
        }
    }
    wantSlide = mind._sliding;

    // Release latch when out of range
    if (mind._sliding && dist > ATTACK_SLIDE_RANGE) {
        mind._sliding = false;
    }

    // Jump when target is above or at close range
    // Velocity-aware: more likely to jump when moving fast to maintain momentum
    if (dist <= ATTACK_JUMP_RANGE) {
        // Velocity-aware jump: higher chance when moving fast
        const velocityJumpBoost = Math.min(hSpeed / 25, 0.3); // Up to 30% boost at 25+ speed
        const jumpChance = 0.7 + velocityJumpBoost; // Base 70% + velocity boost
        if (rng() < jumpChance) {
            wantJump = true;
            // Track jump phase for animation (mirrors client logic)
            if (mind.jumpPhase === "none" || mind.jumpPhase === "land") {
                mind.jumpPhase = "launch";
                mind.jumpPhaseTick = now;
                mind.jumpCount = 1;
            } else if (mind.jumpPhase === "air" && mind.jumpCount < 2) {
                mind.jumpPhase = "doublejump";
                mind.jumpPhaseTick = now;
                mind.jumpCount++;
            }
        }
    }

    // Compute attack target position - aim BEYOND the target to slide THROUGH them
    const attackTargetPos = (() => {
        const dx = target.x - botPos.x;
        const dz = target.z - botPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 1e-6) return toPoint(target, botPos);
        // Aim 3 units beyond the target in the direction of movement
        const beyondDist = 3;
        const normX = dx / dist;
        const normZ = dz / dist;
        return {
            x: target.x + normX * beyondDist,
            y: target.y,
            z: target.z + normZ * beyondDist,
        };
    })();

    return {
        mode: MODES.ATTACK,
        targetPos: attackTargetPos,
        evadeStyle: null,
        wantSlide,
        wantJump,
    };
}

function enterEvade(mind, now, rng) {
    const duration = Math.round(EVADE_BASE_MS + mind.personality.caution * EVADE_SPAN_MS);
    mind.mode = MODES.EVADE;
    mind.evadeStyle = pickEvadeStyle(mind, rng);
    mind.evadeSign = rng() < 0.5 ? -1 : 1;
    mind.evadeRadius = pickEvadeRadius(rng);
    mind.evadeUntil = now + duration;
    mind.stateUntil = mind.evadeUntil;
}

function resolveEvade(mind, botPos, target, now, obstacles, rng, otherBots = []) {
    if (!mind.evadeStyle || now >= mind.evadeUntil) {
        const duration = Math.round(EVADE_BASE_MS + mind.personality.caution * EVADE_SPAN_MS);
        mind.evadeStyle = pickEvadeStyle(mind, rng);
        mind.evadeSign = rng() < 0.5 ? -1 : 1;
        mind.evadeRadius = pickEvadeRadius(rng);
        mind.evadeUntil = now + duration;
        mind.stateUntil = mind.evadeUntil;
    }
    const targetPos = computeEvadeTarget({
        style: mind.evadeStyle,
        botPos,
        playerPos: target,
        obstacles,
        desiredRadius: mind.evadeRadius,
        sign: mind.evadeSign,
        otherBots,
    });
    return {
        mode: MODES.EVADE,
        targetPos,
        evadeStyle: mind.evadeStyle,
        wantSlide: false,
        wantJump: false,
    };
}

function resolveExplore(mind, botPos, now, obstacles, rng, otherBots = []) {
    const reached = mind.waypoint && distanceBetween(mind.waypoint, botPos) <= WAYPOINT_REACHED;
    if (!mind.waypoint || now >= mind.waypointUntil || reached) {
        const duration = Math.round(EXPLORE_BASE_MS + mind.personality.exploreBias * EXPLORE_SPAN_MS);
        mind.waypoint = pickWaypoint(botPos, obstacles, rng, otherBots);
        mind.waypointUntil = now + duration;
        mind.stateUntil = mind.waypointUntil;
    }
    return {
        mode: MODES.EXPLORE,
        targetPos: toPoint(mind.waypoint, botPos),
        evadeStyle: null,
        wantSlide: false,
        wantJump: false,
    };
}

function enterExploreAndResolve(mind, botPos, now, obstacles, rng, otherBots = []) {
    if (mind.mode !== MODES.EXPLORE) {
        mind.mode = MODES.EXPLORE;
        mind.waypoint = null;
        mind.waypointUntil = 0;
    }
    mind.evadeStyle = null;
    return resolveExplore(mind, botPos, now, obstacles, rng, otherBots);
}

/**
 * Advances a bot's state machine one decision tick (10 Hz).
 *
 * Returns {mode, targetPos, evadeStyle, wantSlide, wantJump}.
 */
export function decideBotAction({
    mind,
    botPos,
    target = null,
    now = 0,
    serverTick = null, // Authoritative server tick for timebase unification
    playerRetreating = false,
    playerSliding = false,
    hitRecently = false,
    nearMissRecently = false,
    obstacles = [],
    powerUpTarget = null,
    otherBots = [],
    // Physics state from worker (for jump phase tracking)
    grounded = true,
    velocity = {x: 0, y: 0, z: 0},
} = {}) {
    if (!mind) throw new Error("decideBotAction requires a mind");
    const rng = ensureRng(mind);
    const personality = mind.personality;
    const dist = distanceBetween(botPos, target);

    // Power-up expiry check
    if (mind.powerUp && now >= mind.powerUp.expiresAt) {
        mind.powerUp = null;
    }

    // --- JUMP PHASE TRACKING (mirrors physics worker) ---
    // Use serverTick as authoritative timebase when available, fallback to wall-clock
    // Worker runs at 60Hz (16.67ms/tick), brain runs at 30Hz (every 2 ticks = 33.33ms)
    // Worker uses: JUMP_LAUNCH_TICKS = 2 (~33ms), JUMP_LAND_TICKS = 2 (~33ms)
    const JUMP_LAUNCH_MS = 33; // Match worker's 2 ticks at 60Hz
    const JUMP_LAND_MS = 33; // Match worker's 2 ticks at 60Hz
    const DOUBLE_JUMP_DURATION = 200; // ms

    // Convert serverTick to ms if provided (authoritative timebase)
    const authoritativeNow = serverTick !== null ? serverTick * (1000 / 60) : now;

    if (grounded) {
        mind.jumpCount = 0; // Reset jump count when grounded
        if ((mind.jumpPhase === "air" || mind.jumpPhase === "doublejump") && velocity.y <= 0.1) {
            mind.jumpPhase = "land";
            mind.jumpPhaseTick = authoritativeNow;
        }
        if (mind.jumpPhase === "land" && authoritativeNow - mind.jumpPhaseTick >= JUMP_LAND_MS) {
            mind.jumpPhase = "none";
        }
        if (mind.jumpPhase === "launch" && authoritativeNow - mind.jumpPhaseTick >= JUMP_LAUNCH_MS) {
            if (!grounded) {
                mind.jumpPhase = "air";
                mind.jumpPhaseTick = authoritativeNow;
            }
        }
    } else {
        // Airborne
        if (mind.jumpPhase === "none" || mind.jumpPhase === "land") {
            mind.jumpPhase = "air";
        }
        if (mind.jumpPhase === "launch" && authoritativeNow - mind.jumpPhaseTick >= JUMP_LAUNCH_MS) {
            mind.jumpPhase = "air";
            mind.jumpPhaseTick = authoritativeNow;
        }
        if (mind.jumpPhase === "doublejump" && authoritativeNow - mind.jumpPhaseTick >= DOUBLE_JUMP_DURATION) {
            mind.jumpPhase = "air";
        }
    }

    // Power-up: always collect when empty; when already holding one,
    // make a seeded chance to go for another.
    if (powerUpTarget) {
        const wantsPowerUp = !mind.powerUp || rng() < 0.3;
        if (wantsPowerUp) {
            mind.mode = MODES.COLLECT;
            mind.stateUntil = now + 800;
            const powerUpDist = distanceBetween(botPos, powerUpTarget);
            const result = {
                mode: MODES.COLLECT,
                targetPos: toPoint(powerUpTarget, botPos),
                evadeStyle: null,
                wantSlide: false,
                wantJump: false,
            };
            if (powerUpDist <= 2.5) {
                result.collectPowerUpId = powerUpTarget.id;
            }
            return result;
        }
    }

    // A near miss means the player slid past this bot: counter-attack.
    if (nearMissRecently && target) {
        if (!mind._nearMissActive) {
            mind._nearMissActive = true;
            enterAttack(mind, now);
        }
        mind.stateUntil = Math.max(mind.stateUntil, now + NEAR_MISS_HOLD_MS);
        return resolveAttack(mind, botPos, target, now, rng, velocity);
    }
    mind._nearMissActive = false;

    // Being hit forces a fresh fight-or-flight choice on the rising edge.
    if (hitRecently && target) {
        if (!mind._hitActive) {
            mind._hitActive = true;
            if (rng() < attackBias(personality)) enterAttack(mind, now);
            else enterEvade(mind, now, rng);
        }
        return mind.mode === MODES.ATTACK
            ? resolveAttack(mind, botPos, target, now, rng, velocity)
            : resolveEvade(mind, botPos, target, now, obstacles, rng, otherBots);
    }
    mind._hitActive = false;

    // Hold an active ATTACK/EVADE until its state duration expires.
    if (now < mind.stateUntil && (mind.mode === MODES.ATTACK || mind.mode === MODES.EVADE)) {
        if (!target || dist > DISENGAGE_RANGE) {
            return enterExploreAndResolve(mind, botPos, now, obstacles, rng, otherBots);
        }
        return mind.mode === MODES.ATTACK
            ? resolveAttack(mind, botPos, target, now, rng, velocity)
            : resolveEvade(mind, botPos, target, now, obstacles, rng, otherBots);
    }

    // Out of proximity (or no target): wander.
    if (!target || dist > PROXIMITY_RANGE) {
        return enterExploreAndResolve(mind, botPos, now, obstacles, rng, otherBots);
    }

    // Player is inside proximity — pick a fight or dance around them.
    const veryClose = dist <= CLOSE_RANGE;
    let wantsAttack;
    if (playerRetreating) {
        // Chasing a fleeing player is a gamble: aggressive bots commit harder.
        wantsAttack = rng() < clamp01(0.25 + personality.aggression * 0.6);
    } else if (veryClose) {
        // A sliding player is scary to cautious bots; aggressive bots pounce.
        const backsOffSliding = playerSliding && personality.caution > 0.6;
        wantsAttack = !backsOffSliding && (personality.caution < 0.65 || rng() < attackBias(personality));
    } else {
        wantsAttack = rng() < attackBias(personality);
    }

    if (wantsAttack) {
        enterAttack(mind, now);
        return resolveAttack(mind, botPos, target, now, rng, velocity);
    }

    enterEvade(mind, now, rng);
    return resolveEvade(mind, botPos, target, now, obstacles, rng, otherBots);
}
