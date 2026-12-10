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

export const BOT_TABLE_MIN = -270;
export const BOT_TABLE_MAX = 270;
export const BOT_TABLE_MARGIN = 25;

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
 * Computes bot input + camera rotation to approach targetPos while steering
 * away from table edges. Snaps heading directly (no slow smoothing) to avoid
 * the initial 180° flee; client interpolation smooths the visuals.
 *
 * Coordinate system: Worker forward for camRot θ is (-sinθ, -cosθ).
 * To move toward world direction (dx, dz), we need camRot = atan2(-dx, -dz).
 */
export function computeBotSteering({
    botPos,
    targetPos,
    camRot = 0,
    tableMin = BOT_TABLE_MIN,
    tableMax = BOT_TABLE_MAX,
    margin = BOT_TABLE_MARGIN,
    debugLabel = "",
    // Personality modifiers for varied behavior
    personality = null,
} = {}) {
    const input = {w: true, a: false, s: false, d: false, jump: false, walk: false, dash: false, slide: false};
    let nearestDist = Infinity;
    if (!botPos) return {camRot, input, nearestDist};

    if (targetPos) {
        const dx = targetPos.x - botPos.x;
        const dz = targetPos.z - botPos.z;
        nearestDist = Math.hypot(dx, dz);

        // Personality-based approach distance: cautious bots keep more distance
        const approachDistance = personality
            ? 3 + personality.caution * 5 // 3-8 units based on caution
            : 5; // default

        // Smooth approach: reduce forward input as we get closer, but don't stop completely
        // This prevents oscillation when at the approach distance boundary
        let forwardInput = 1.0;
        if (nearestDist <= approachDistance * 1.5) {
            // Smoothly reduce forward input as we approach the target distance
            forwardInput = Math.max(0.2, (nearestDist - approachDistance * 0.5) / (approachDistance * 1.0));
        }
        input.w = forwardInput > 0.5; // Only move forward if input is strong enough

        const desiredRot = Math.atan2(dx, dz); // desired world direction (sin=dx/r, cos=dz/r)
        const {avoidX, avoidZ, avoidStrength} = computeEdgeAvoidance(botPos, tableMin, tableMax, margin);
        const moveX = Math.sin(desiredRot) + avoidX * avoidStrength;
        const moveZ = Math.cos(desiredRot) + avoidZ * avoidStrength;
        const moveLen = Math.hypot(moveX, moveZ);
        if (moveLen > 1e-6) {
            const normX = moveX / moveLen;
            const normZ = moveZ / moveLen;
            // Worker forward for camRot θ is (-sinθ, -cosθ); invert the desired direction.
            camRot = Math.atan2(-normX, -normZ);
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
                )} desiredRot=${desiredRot.toFixed(3)} camRot=${camRot.toFixed(3)} avoid=(${avoidX.toFixed(
                    2
                )},${avoidZ.toFixed(2)}) strength=${avoidStrength.toFixed(2)}`
            );
        }
    } else {
        const {avoidX, avoidZ, avoidStrength} = computeEdgeAvoidance(botPos, tableMin, tableMax, margin);
        if (avoidStrength > 0) {
            const len = Math.hypot(avoidX, avoidZ);
            if (len > 1e-6) camRot = Math.atan2(-avoidX / len, -avoidZ / len);
        }
    }
    return {camRot, input, nearestDist};
}
