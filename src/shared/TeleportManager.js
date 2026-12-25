/**
 * TeleportManager — Pure teleport target computation, sanitization, and confirmation.
 * Retry capping and body I/O stay in the callers (PlayerController/NetworkBroadcaster).
 * No React, no Three.js, no Rapier — only plain JS objects and math.
 * Used by PlayerController, NetworkBroadcaster, and the game store for spawn/respawn targets.
 */

export const TELEPORT_BOUNDS = {x: 290, yMin: -50, yMax: 400, z: 290};
export const TABLE_HALF = 280;
export const PLATFORM_ZONES = [
    {cx: 0, cz: 0, rx: 50, rz: 35},
    {cx: 0, cz: -45, rx: 40, rz: 20},
    {cx: 0, cz: -22.5, rx: 12, rz: 15},
];
export const SAFE_DIST = 22;
export const TELEPORT_CONFIRM_DIST = 0.5;
export const MAX_TELEPORT_RETRIES = 60;

// Lobby Platform 1 surface is y=101. The player collider is a capsule with
// radius 1.5 and half-height 1, so its half-total-height is 2.5; the body
// center must be 103.5 to rest on the surface (the visual group offset is -2.5).
export const LOBBY_PLATFORM_TOP_Y = 101;
export const PLAYER_CAPSULE_RADIUS = 1.5;
export const PLAYER_CAPSULE_HALF_HEIGHT = 1;
export const PLAYER_HALF_TOTAL_HEIGHT = PLAYER_CAPSULE_RADIUS + PLAYER_CAPSULE_HALF_HEIGHT; // 2.5
export const LOBBY_SPAWN_Y = LOBBY_PLATFORM_TOP_Y + PLAYER_HALF_TOTAL_HEIGHT; // 103.5
export const LOBBY_SPAWN = {x: 0, y: LOBBY_SPAWN_Y, z: 0};

// Start game trigger is at (0, 101, -40) with a 4m radius (Arena.jsx). Restart
// respawns 7m from it: inside the 10m restart radius, outside the 4m trigger.
export const START_GAME_POSITION = {x: 0, y: LOBBY_PLATFORM_TOP_Y, z: -40};
export const LOBBY_RESTART_RADIUS = 10;
export const LOBBY_RESTART_OFFSET_Z = 7;
export const LOBBY_RESTART_SPAWN = {
    x: START_GAME_POSITION.x,
    y: LOBBY_SPAWN_Y,
    z: START_GAME_POSITION.z + LOBBY_RESTART_OFFSET_Z,
};

/**
 * Seeded random (matches Arena.jsx seededRandom(42)).
 */
export function createSeededRandom(seed) {
    let s = seed;
    return () => {
        s = (s * 9301 + 49297) % 233280;
        return s / 233280;
    };
}

/**
 * Build the 20 cereal-box positions used to keep spawn points clear.
 * Deterministic for the default seed 42.
 * @param {Function} [rand] - Random source returning [0, 1)
 * @returns {{x: number, z: number}[]}
 */
export function buildCerealPositions(rand = createSeededRandom(42)) {
    const cerealPositions = [];
    for (let i = 0; i < 20; i++) {
        let bx,
            bz,
            valid = false,
            attempts = 0;
        while (!valid && attempts < 100) {
            bx = (rand() - 0.5) * 520;
            bz = (rand() - 0.5) * 520;
            attempts++;
            if (Math.abs(bx) < 45 && bz > -75 && bz < 30) continue;
            let ok = true;
            for (const b of cerealPositions) {
                if (Math.hypot(bx - b.x, bz - b.z) < 42) {
                    ok = false;
                    break;
                }
            }
            if (ok) valid = true;
        }
        if (valid) cerealPositions.push({x: bx, z: bz});
    }
    return cerealPositions;
}

/**
 * Find a random spawn point avoiding platform zones and cereal boxes.
 * Falls back to (0, 80) after 200 attempts.
 * @param {Function} [targetRand] - Random source returning [0, 1)
 * @param {Array} [cerealPositions] - Precomputed cereal positions
 * @returns {{x: number, y: number, z: number}}
 */
export function findRandomSpawnPoint(targetRand = Math.random, cerealPositions = buildCerealPositions()) {
    let tx,
        tz,
        placed = false;
    for (let attempt = 0; attempt < 200; attempt++) {
        tx = (targetRand() - 0.5) * TABLE_HALF * 2;
        tz = (targetRand() - 0.5) * TABLE_HALF * 2;
        let inZone = false;
        for (const z of PLATFORM_ZONES) {
            if (Math.abs(tx - z.cx) < z.rx && Math.abs(tz - z.cz) < z.rz) {
                inZone = true;
                break;
            }
        }
        if (inZone) continue;
        let tooClose = false;
        for (const b of cerealPositions) {
            if (Math.hypot(tx - b.x, tz - b.z) < SAFE_DIST) {
                tooClose = true;
                break;
            }
        }
        if (tooClose) continue;
        placed = true;
        break;
    }
    if (!placed) {
        tx = 0;
        tz = 80;
    }
    const ty = 15; // 15m above arena floor

    return {x: tx, y: ty, z: tz};
}

/**
 * Compute a teleport target position.
 * If pendingTeleportTarget is provided, return it unsanitized (callers must run
 * sanitizeTeleportTarget before applying). Otherwise generate a random position
 * avoiding cereal boxes and platform zones.
 * @param {Object|null} [params] - {pendingTeleportTarget} or null/undefined
 * @returns {{x: number, y: number, z: number}}
 */
export function computeTeleportTarget(params = {}) {
    const {pendingTeleportTarget} = params ?? {};
    if (pendingTeleportTarget) {
        return {x: pendingTeleportTarget.x, y: pendingTeleportTarget.y, z: pendingTeleportTarget.z};
    }

    return findRandomSpawnPoint();
}

/**
 * Sanitize a teleport target. Returns null for invalid input.
 * Clamps values to world bounds.
 * @param {Object|null} t - {x, y, z} or null
 * @returns {{x: number, y: number, z: number}|null}
 */
export function sanitizeTeleportTarget(t) {
    if (!t) return null;
    const x = Number(t.x),
        y = Number(t.y),
        z = Number(t.z);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
    return {
        x: Math.max(-TELEPORT_BOUNDS.x, Math.min(TELEPORT_BOUNDS.x, x)),
        y: Math.max(TELEPORT_BOUNDS.yMin, Math.min(TELEPORT_BOUNDS.yMax, y)),
        z: Math.max(-TELEPORT_BOUNDS.z, Math.min(TELEPORT_BOUNDS.z, z)),
    };
}

/**
 * Check if a teleport is confirmed (distance < 0.5m).
 * @param {number} cx - Current x
 * @param {number} cy - Current y
 * @param {number} cz - Current z
 * @param {number} tx - Target x
 * @param {number} ty - Target y
 * @param {number} tz - Target z
 * @returns {boolean}
 */
export function isTeleportConfirmed(cx, cy, cz, tx, ty, tz) {
    const dx = cx - tx;
    const dy = cy - ty;
    const dz = cz - tz;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return dist < TELEPORT_CONFIRM_DIST;
}

/**
 * Decide what to do with a pending teleport target. Shared by PlayerController
 * and NetworkBroadcaster so the confirm/reapply/repair/give-up logic cannot drift.
 * @param {Object} params
 * @param {{x: number, y: number, z: number}|null} params.target - Sanitized target, or null/invalid
 * @param {number} params.retries - Current retry count
 * @param {boolean} [params.bodyAvailable] - Whether a rigid body is available (default true)
 * @param {Function} [params.getCurrent] - Returns the current body translation (or null/non-finite)
 * @param {number} [params.maxRetries] - Maximum attempts before giving up
 * @returns {{action: "drop"|"giveUp"|"wait"|"repair"|"confirm"|"reapply", target?: {x: number, y: number, z: number}, nextRetries: number}}
 */
export function resolveTeleportAction({
    target,
    retries,
    getCurrent,
    bodyAvailable = true,
    maxRetries = MAX_TELEPORT_RETRIES,
} = {}) {
    if (!target) return {action: "drop", nextRetries: 0};

    const nextRetries = (retries || 0) + 1;
    if (nextRetries > maxRetries) return {action: "giveUp", nextRetries: 0};
    if (!bodyAvailable) return {action: "wait", nextRetries};

    const current = getCurrent ? getCurrent() : null;
    if (!current || !Number.isFinite(current.x) || !Number.isFinite(current.y) || !Number.isFinite(current.z)) {
        return {action: "repair", target, nextRetries};
    }
    if (isTeleportConfirmed(current.x, current.y, current.z, target.x, target.y, target.z)) {
        return {action: "confirm", target, nextRetries: 0};
    }
    return {action: "reapply", target, nextRetries};
}