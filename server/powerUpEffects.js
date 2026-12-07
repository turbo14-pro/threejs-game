/**
 * Pure power-up lifecycle helpers shared by the physics worker and the
 * main-thread authority.
 *
 * No timers, no globals, no mutation: every function takes its inputs
 * explicitly so the same inputs always produce the same output. That keeps the
 * worker's per-tick logic deterministic and lets us unit-test the exact rules
 * the simulation relies on.
 */

import {POWERUP_DURATIONS, POWERUP_EFFECTS} from "../src/config/playerConfig.js";

// Duration used when a rarity has no configured value (defensive fallback).
const FALLBACK_DURATION_SECONDS = 120;

/**
 * Returns the absolute expiry timestamp (ms) for a power-up.
 * Keeps an existing `expiresAt` when present so the authority's value wins.
 */
export function resolvePowerUpExpiresAt(powerUp, now = Date.now()) {
    if (!powerUp) return null;
    if (Number.isFinite(powerUp.expiresAt)) return powerUp.expiresAt;
    return now + (POWERUP_DURATIONS[powerUp.rarity] || FALLBACK_DURATION_SECONDS) * 1000;
}

/**
 * True once the power-up's lifetime has elapsed.
 */
export function isPowerUpExpired(powerUp, now = Date.now()) {
    return Boolean(powerUp?.expiresAt) && now >= powerUp.expiresAt;
}

/**
 * Movement speed multiplier contributed by an active speed power-up.
 * Returns 1 (a no-op multiplier) when no speed power-up is active.
 */
export function getSpeedMultiplier(powerUp) {
    if (powerUp?.category !== "speed" || !powerUp.rarity) return 1;
    return POWERUP_EFFECTS.speed[powerUp.rarity]?.speedMultiplier ?? 1;
}

/**
 * Reduces an internal power-up record to the fields clients need.
 */
export function normalizePowerUp(powerUp) {
    if (!powerUp) return null;
    return {
        category: powerUp.category,
        rarity: powerUp.rarity,
        expiresAt: powerUp.expiresAt,
    };
}
