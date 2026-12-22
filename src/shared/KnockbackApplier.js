/**
 * KnockbackApplier — Pure knockback force computation.
 * No React, no Three.js, no Rapier — only plain JS objects and math.
 * Used by PlayerController for knockback effect application.
 */

const DURATION = 0.55; // seconds
const MAX_FORCE = 250;
const VERTICAL_POP_BASE = 55;

/**
 * Compute knockback velocity and duration.
 * @param {Object} dir - {x, z} knockback direction (unit vector)
 * @param {number} force - Knockback force magnitude
 * @returns {{vx: number, vz: number, vy: number, duration: number}}
 */
export function computeKnockback(dir, force) {
    const normalizedForce = Math.min(1, force / MAX_FORCE);
    const vx = dir.x * force;
    const vz = dir.z * force;
    const vy = VERTICAL_POP_BASE * normalizedForce;
    return {vx, vz, vy, duration: DURATION};
}
