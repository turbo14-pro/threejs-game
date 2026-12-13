/**
 * Server-side Power-up Manager
 * Authoritative spawn/collection for power-up coins.
 * Mirrors client PowerUpManager.jsx logic but runs on the server.
 */

import {POWERUP_EFFECTS, POWERUP_DURATIONS, POWERUP_COLLECT_DISTANCE} from "../src/config/playerConfig.js";
import {debugLog} from "../src/utils/debugLog.js";

// Arena bounds (matching client PowerUpManager.jsx)
const TABLE_BOUNDS = {minX: -290, maxX: 290, minZ: -290, maxZ: 290};
const EXCLUSION_ZONES = [
    {minX: -35, maxX: 35, minZ: -15, maxZ: 15}, // Platform 1
    {minX: -35, maxX: 35, minZ: -60, maxZ: -30}, // Platform 2
    {minX: -7.5, maxX: 7.5, minZ: -32.5, maxZ: -12.5}, // Bridge
];

const MAX_COINS = 8;
const MIN_SPAWN_INTERVAL = 60; // seconds
const MAX_SPAWN_INTERVAL = 180; // seconds
const MIN_DISTANCE_BETWEEN = 10;
// Horizontal pickup radius. Power-ups spawn at y=50 and drop visually, so only
// the ground-plane (x/z) separation matters when validating a collection.
export const COLLECTION_DISTANCE = POWERUP_COLLECT_DISTANCE;

const CATEGORIES = ["jump", "speed", "dash", "slide"];
const RARITY_WEIGHTS = [
    {rarity: "bronze", weight: 0.4},
    {rarity: "silver", weight: 0.3},
    {rarity: "gold", weight: 0.2},
    {rarity: "diamond", weight: 0.1},
];

let powerUpIdCounter = 0;
let powerUps = new Map(); // id -> { id, position, category, rarity, spawnedAt, collectedBy: null }
let spawnTimer = null;
let nextSpawnInterval = 0;

function getRandomSpawnPosition(existingPowerUps) {
    for (let attempt = 0; attempt < 5; attempt++) {
        let x, z;
        let insideExclusion;
        do {
            x = TABLE_BOUNDS.minX + Math.random() * (TABLE_BOUNDS.maxX - TABLE_BOUNDS.minX);
            z = TABLE_BOUNDS.minZ + Math.random() * (TABLE_BOUNDS.maxZ - TABLE_BOUNDS.minZ);
            insideExclusion = EXCLUSION_ZONES.some(
                (zone) => x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ
            );
        } while (insideExclusion);

        const tooClose = existingPowerUps.some((p) => {
            const dx = p.position[0] - x;
            const dz = p.position[2] - z;
            return Math.sqrt(dx * dx + dz * dz) < MIN_DISTANCE_BETWEEN;
        });
        if (!tooClose) return [x, 50, z];
    }
    const x = TABLE_BOUNDS.minX + Math.random() * (TABLE_BOUNDS.maxX - TABLE_BOUNDS.minX);
    const z = TABLE_BOUNDS.minZ + Math.random() * (TABLE_BOUNDS.maxZ - TABLE_BOUNDS.minZ);
    return [x, 50, z];
}

function getRandomCategory() {
    return CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
}

function getRandomRarity() {
    const r = Math.random();
    let cumulative = 0;
    for (const {rarity, weight} of RARITY_WEIGHTS) {
        cumulative += weight;
        if (r <= cumulative) return rarity;
    }
    return "bronze";
}

function randomSpawnInterval() {
    return MIN_SPAWN_INTERVAL + Math.random() * (MAX_SPAWN_INTERVAL - MIN_SPAWN_INTERVAL);
}

function spawnPowerUp() {
    if (powerUps.size >= MAX_COINS) return null;

    const id = ++powerUpIdCounter;
    const position = getRandomSpawnPosition(Array.from(powerUps.values()));
    const category = getRandomCategory();
    const rarity = getRandomRarity();
    const spawnedAt = Date.now();

    const powerUp = {id, position, category, rarity, spawnedAt, collectedBy: null};
    powerUps.set(id, powerUp);
    debugLog(
        "powerup",
        `[SPAWN] Power-up spawned: id=${id}, category=${category}, rarity=${rarity}, pos=(${position[0].toFixed(
            1
        )}, ${position[1].toFixed(1)}, ${position[2].toFixed(1)}), total=${powerUps.size}`
    );
    return powerUp;
}

function collectPowerUp(powerUpId, collectorId) {
    const powerUp = powerUps.get(powerUpId);
    if (!powerUp || powerUp.collectedBy) return null;

    powerUp.collectedBy = collectorId;
    powerUps.delete(powerUpId);
    return powerUp;
}

function getActivePowerUps() {
    return Array.from(powerUps.values()).map((p) => ({
        id: p.id,
        position: p.position,
        category: p.category,
        rarity: p.rarity,
    }));
}

/**
 * True when a collector's ground-plane position is within the pickup radius of
 * a power-up. Vertical separation is ignored on purpose: power-ups spawn high
 * (y=50) and only their x/z position is authoritative for collection.
 */
function isWithinCollectionDistance(collectorPos, powerUpPosition, tolerance = COLLECTION_DISTANCE) {
    if (!collectorPos || !Array.isArray(powerUpPosition)) return false;
    const dx = collectorPos.x - powerUpPosition[0];
    const dz = collectorPos.z - powerUpPosition[2];
    return Math.hypot(dx, dz) <= tolerance;
}

function startSpawnLoop(broadcastFn) {
    if (spawnTimer) return;

    debugLog("powerup", `[SPAWN LOOP] Starting power-up spawn loop`);

    // Spawn one immediately so players and bots have something to collect,
    // then continue on the existing randomised 60–180 s cadence.
    const initialPowerUp = spawnPowerUp();
    if (initialPowerUp) {
        broadcastFn({type: "powerUpSpawn", powerUp: initialPowerUp});
        debugLog("powerup", `[SPAWN LOOP] Initial power-up broadcasted`);
    } else {
        debugLog("powerup", `[SPAWN LOOP] Failed to spawn initial power-up (max coins reached?)`);
    }

    nextSpawnInterval = randomSpawnInterval();
    let nextSpawnAt = Date.now() + nextSpawnInterval * 1000;
    debugLog("powerup", `[SPAWN LOOP] Next spawn in ${nextSpawnInterval.toFixed(1)}s`);

    spawnTimer = setInterval(() => {
        const now = Date.now();
        if (now >= nextSpawnAt) {
            const powerUp = spawnPowerUp();
            if (powerUp) {
                broadcastFn({type: "powerUpSpawn", powerUp});
                debugLog(
                    "powerup",
                    `[SPAWN LOOP] Periodic power-up broadcasted, next in ${nextSpawnInterval.toFixed(1)}s`
                );
            } else {
                debugLog("powerup", `[SPAWN LOOP] Failed to spawn periodic power-up (max coins reached?)`);
            }
            nextSpawnInterval = randomSpawnInterval();
            nextSpawnAt = now + nextSpawnInterval * 1000;
        }

        // Clean up old collected power-ups (shouldn't happen but safety)
        for (const [id, p] of powerUps) {
            if (p.collectedBy && now - p.spawnedAt > 300000) {
                // 5 min max lifetime
                powerUps.delete(id);
                debugLog("powerup", `[SPAWN LOOP] Cleaned up old collected power-up: ${id}`);
            }
        }
    }, 1000);
}

function stopSpawnLoop() {
    if (spawnTimer) {
        clearInterval(spawnTimer);
        spawnTimer = null;
    }
}

function getPowerUpState() {
    return getActivePowerUps();
}

function handleCollection(powerUpId, collectorId, broadcastFn) {
    const powerUp = collectPowerUp(powerUpId, collectorId);
    if (powerUp) {
        broadcastFn({type: "powerUpCollected", powerUpId, collectorId, powerUp});
        return powerUp;
    }
    return null;
}

export {
    startSpawnLoop,
    stopSpawnLoop,
    getPowerUpState,
    getActivePowerUps,
    collectPowerUp,
    handleCollection,
    isWithinCollectionDistance,
    POWERUP_EFFECTS,
    POWERUP_DURATIONS,
};
