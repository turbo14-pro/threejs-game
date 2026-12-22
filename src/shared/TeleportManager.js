/**
 * TeleportManager — Pure teleport target computation and retry logic.
 * No React, no Three.js, no Rapier — only plain JS objects and math.
 * Used by PlayerController for teleport/respawn target computation.
 */

const TELEPORT_BOUNDS = {x: 290, yMin: -50, yMax: 400, z: 290};
const TABLE_HALF = 280;
const PLATFORM_ZONES = [
    {cx: 0, cz: 0, rx: 50, rz: 35},
    {cx: 0, cz: -45, rx: 40, rz: 20},
    {cx: 0, cz: -22.5, rx: 12, rz: 15},
];
const SAFE_DIST = 22;
const CENTER_ZONE_X = 45;
const CENTER_ZONE_Z_MIN = -75;
const CENTER_ZONE_Z_MAX = 30;
const TELEPORT_CONFIRM_DIST = 0.5;

/**
 * Seeded random (matches Arena.jsx seededRandom(42)).
 */
function createSeededRandom(seed) {
    let s = seed;
    return () => {
        s = (s * 9301 + 49297) % 233280;
        return s / 233280;
    };
}

/**
 * Compute a teleport target position.
 * If pendingTeleportTarget is provided, use it directly.
 * Otherwise, generate a random position avoiding cereal boxes and platform zones.
 * @param {Object} params
 * @param {Object|null} params.pendingTeleportTarget - {x, y, z} or null
 * @returns {{x: number, y: number, z: number}}
 */
export function computeTeleportTarget({pendingTeleportTarget} = {}) {
    if (pendingTeleportTarget) {
        return {x: pendingTeleportTarget.x, y: pendingTeleportTarget.y, z: pendingTeleportTarget.z};
    }

    // Replicate cereal box positions (must match Arena.jsx seededRandom(42))
    const rand = createSeededRandom(42);
    const cerealPositions = [];
    for (let i = 0; i < 20; i++) {
        let bx, bz, valid = false, attempts = 0;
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

    let tx, tz, placed = false;
    for (let attempt = 0; attempt < 200; attempt++) {
        tx = (Math.random() - 0.5) * TABLE_HALF * 2;
        tz = (Math.random() - 0.5) * TABLE_HALF * 2;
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
