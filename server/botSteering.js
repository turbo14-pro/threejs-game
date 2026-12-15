/**
 * Bot steering — pure, testable heading math shared with the physics worker.
 *
 * Convention (matches src/shared/characterControl.js computeVelocity and the
 * physics worker's dash/slide): for a camera rotation θ the forward direction
 * is (-sin θ, -cos θ). Therefore to move toward a world direction (dx, dz) we
 * must invert it: camRot = atan2(-dx, -dz).
 *
 * No imports — this module is pure so it can be unit-tested in isolation and
 * imported by both the worker and the main thread.
 */
import {debugLog} from "../src/utils/debugLog.js";

export const BOT_TABLE_MIN = -270;
export const BOT_TABLE_MAX = 270;
export const BOT_TABLE_MARGIN = 25;
export const BOT_SEPARATION_RADIUS = 8; // Minimum distance between bots
export const BOT_SEPARATION_WEIGHT = 1.5; // Strength of separation force
export const BOT_OBSTACLE_RADIUS = 12; // Detection radius for obstacles
export const BOT_OBSTACLE_WEIGHT = 2.0; // Strength of obstacle avoidance

export function shortestAngleDiff(from, to) {
    let diff = to - from;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
}

/**
 * Computes a unit-ish push vector away from any nearby table edge.
 * Returns {avoidX, avoidZ, avoidStrength}; avoidStrength is 0 when safely away.
 */
export function computeEdgeAvoidance(
    botPos,
    tableMin = BOT_TABLE_MIN,
    tableMax = BOT_TABLE_MAX,
    margin = BOT_TABLE_MARGIN
) {
    let avoidX = 0;
    let avoidZ = 0;
    let avoidStrength = 0;
    const dLeft = botPos.x - tableMin;
    if (dLeft < margin) {
        const s = 1 - dLeft / margin;
        avoidX += s;
        avoidStrength = Math.max(avoidStrength, s);
    }
    const dRight = tableMax - botPos.x;
    if (dRight < margin) {
        const s = 1 - dRight / margin;
        avoidX -= s;
        avoidStrength = Math.max(avoidStrength, s);
    }
    const dFront = botPos.z - tableMin;
    if (dFront < margin) {
        const s = 1 - dFront / margin;
        avoidZ += s;
        avoidStrength = Math.max(avoidStrength, s);
    }
    const dBack = tableMax - botPos.z;
    if (dBack < margin) {
        const s = 1 - dBack / margin;
        avoidZ -= s;
        avoidStrength = Math.max(avoidStrength, s);
    }
    return {avoidX, avoidZ, avoidStrength};
}

/**
 * Computes a separation vector to push away from nearby bots.
 * Returns {sepX, sepZ, sepStrength}; sepStrength is 0 when no nearby bots.
 */
export function computeBotSeparation(
    botPos,
    otherBots,
    radius = BOT_SEPARATION_RADIUS,
    weight = BOT_SEPARATION_WEIGHT
) {
    let sepX = 0;
    let sepZ = 0;
    let sepStrength = 0;

    for (const other of otherBots) {
        if (!other || !other.pos) continue;
        const dx = botPos.x - other.pos.x;
        const dz = botPos.z - other.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0 && dist < radius) {
            // Push away inversely proportional to distance
            const push = ((radius - dist) / radius) * weight;
            sepX += (dx / dist) * push;
            sepZ += (dz / dist) * push;
            sepStrength = Math.max(sepStrength, push);
        }
    }
    return {sepX, sepZ, sepStrength};
}

/**
 * Computes an avoidance vector to push away from nearby obstacles (cereal boxes).
 * Returns {obsX, obsZ, obsStrength}; obsStrength is 0 when no nearby obstacles.
 */
export function computeObstacleAvoidance(
    botPos,
    obstacles,
    radius = BOT_OBSTACLE_RADIUS,
    weight = BOT_OBSTACLE_WEIGHT
) {
    let obsX = 0;
    let obsZ = 0;
    let obsStrength = 0;

    for (const obstacle of obstacles) {
        if (!Number.isFinite(obstacle?.x) || !Number.isFinite(obstacle?.z)) continue;
        const dx = botPos.x - obstacle.x;
        const dz = botPos.z - obstacle.z;
        const dist = Math.hypot(dx, dz);
        // Obstacle clearance = half diagonal + margin
        const clearance = Math.hypot(obstacle.w || 0, obstacle.d || 0) / 2 + 2;
        if (dist > 0 && dist < clearance + radius) {
            // Push away inversely proportional to distance
            const push = ((clearance + radius - dist) / (clearance + radius)) * weight;
            obsX += (dx / dist) * push;
            obsZ += (dz / dist) * push;
            obsStrength = Math.max(obsStrength, push);
        }
    }
    return {obsX, obsZ, obsStrength};
}

/**
 * Computes bot input + rotation to approach targetPos while steering
 * away from table edges, other bots, and obstacles. Snaps heading directly (no slow smoothing) to avoid
 * the initial 180° flee; client interpolation smooths the visuals.
 *
 * Coordinate system: Worker forward for rotation θ is (-sinθ, -cosθ).
 * To move toward world direction (dx, dz), we need rotation = atan2(-dx, -dz).
 * Returns 'rot' (camRot for physics) and 'facingRot' (world movement direction for model alignment).
 */
export function computeBotSteering({
    botPos,
    targetPos,
    rot = 0, // Single rotation field (world movement direction) - renamed from 'rotation' to match server
    tableMin = BOT_TABLE_MIN,
    tableMax = BOT_TABLE_MAX,
    margin = BOT_TABLE_MARGIN,
    debugLabel = "",
    // Personality modifiers for varied behavior
    personality = null,
    // Other bots for separation
    otherBots = [],
    // Obstacles for avoidance (cereal boxes)
    obstacles = [],
    // Bot mode for behavior adjustments
    mode = "EXPLORE",
} = {}) {
    const input = {w: true, a: false, s: false, d: false, jump: false, walk: false, dash: false, slide: false};
    let nearestDist = Infinity;
    let facingRot = 0;
    if (!botPos) return {rot, facingRot, input, nearestDist};

    if (targetPos) {
        const dx = targetPos.x - botPos.x;
        const dz = targetPos.z - botPos.z;
        nearestDist = Math.hypot(dx, dz);

        // Personality-based approach distance: cautious bots keep more distance
        // For COLLECT mode, always move to target (collection distance ~3.5)
        // For ATTACK mode, allow closer approach for slide attacks
        let approachDistance;
        if (mode === "COLLECT") {
            approachDistance = 1; // Move all the way to power-up
        } else if (mode === "ATTACK") {
            approachDistance = 2; // Get close for slide attacks
        } else {
            approachDistance = personality
                ? 3 + personality.caution * 5 // 3-8 units based on caution
                : 5; // default
        }

        // Smooth approach: reduce speed as we get closer, but don't stop completely
        // This prevents oscillation when at the approach distance boundary
        let forwardInput = 1.0;
        if (nearestDist <= approachDistance * 1.5) {
            // Smoothly reduce forward input as we approach the target distance
            forwardInput = Math.max(0.2, (nearestDist - approachDistance * 0.5) / (approachDistance * 1.0));
        }
        // Always move forward when we have a target; use walk input to control speed
        input.w = true;
        // Use walk input to slow down when close to target (walk speed vs sprint speed)
        input.walk = forwardInput < 0.7;

        const desiredRot = Math.atan2(dx, dz); // desired world direction (sin=dx/r, cos=dz/r)
        const {avoidX, avoidZ, avoidStrength} = computeEdgeAvoidance(botPos, tableMin, tableMax, margin);
        const {sepX, sepZ, sepStrength} = computeBotSeparation(botPos, otherBots);
        const {obsX, obsZ, obsStrength} = computeObstacleAvoidance(botPos, obstacles);

        // Combine desired direction with edge avoidance, bot separation, and obstacle avoidance
        const moveX = Math.sin(desiredRot) + avoidX * avoidStrength + sepX + obsX;
        const moveZ = Math.cos(desiredRot) + avoidZ * avoidStrength + sepZ + obsZ;
        const moveLen = Math.hypot(moveX, moveZ);
        if (moveLen > 1e-6) {
            const normX = moveX / moveLen;
            const normZ = moveZ / moveLen;
            // Worker forward for rotation θ is (-sinθ, -cosθ).
            // To move toward world direction (normX, normZ), we need camRot = atan2(-normX, -normZ).
            // Return camRot (camera rotation) for physics worker.
            rot = Math.atan2(-normX, -normZ);
            // facingRot is the actual world movement direction (for model alignment)
            facingRot = Math.atan2(normX, normZ);
        }
        if (nearestDist < 15) input.jump = true;

        // DEBUG: Log steering decisions
        if (debugLabel && Math.random() < 0.001) {
            debugLog(
                "bot",
                `[STEER ${debugLabel}] bot=(${botPos.x.toFixed(1)},${botPos.z.toFixed(
                    1
                )}) target=(${targetPos.x.toFixed(1)},${targetPos.z.toFixed(1)}) dx=${dx.toFixed(1)} dz=${dz.toFixed(
                    1
                )} desiredRot=${desiredRot.toFixed(3)} rot=${rot.toFixed(3)} avoid=(${avoidX.toFixed(
                    2
                )},${avoidZ.toFixed(2)}) strength=${avoidStrength.toFixed(2)} sep=(${sepX.toFixed(2)},${sepZ.toFixed(
                    2
                )}) sepStr=${sepStrength.toFixed(2)} obs=(${obsX.toFixed(2)},${obsZ.toFixed(
                    2
                )}) obsStr=${obsStrength.toFixed(2)}`
            );
        }
    } else {
        const {avoidX, avoidZ, avoidStrength} = computeEdgeAvoidance(botPos, tableMin, tableMax, margin);
        const {sepX, sepZ, sepStrength} = computeBotSeparation(botPos, otherBots);
        const {obsX, obsZ, obsStrength} = computeObstacleAvoidance(botPos, obstacles);
        if (avoidStrength > 0 || sepStrength > 0 || obsStrength > 0) {
            const moveX = avoidX * avoidStrength + sepX + obsX;
            const moveZ = avoidZ * avoidStrength + sepZ + obsZ;
            const len = Math.hypot(moveX, moveZ);
            if (len > 1e-6) {
                const normX = moveX / len;
                const normZ = moveZ / len;
                // Worker forward for rotation θ is (-sinθ, -cosθ).
                // To move toward world direction (normX, normZ), we need camRot = atan2(-normX, -normZ).
                rot = Math.atan2(-normX, -normZ);
                // facingRot is the actual world movement direction (for model alignment)
                facingRot = Math.atan2(normX, normZ);
            }
        }
    }
    return {rot, facingRot, input, nearestDist};
}
