/**
 * GroundProbe — Pure ground detection via ShapeCast.
 * No React, no Three.js, no Rapier — only plain JS objects and math.
 * castShape is injected as a parameter for testability.
 * Used by PlayerController for reliable ground detection.
 */

const GLUE_DISTANCE = 2.5; // Distance from center for glue sensor
const IMPACT_DISTANCE = 3.0; // Longer distance for impact sensor (detects ground first)
const SHAPE_ROTATION = {w: 1.0, x: 0.0, y: 0.0, z: 0.0};
const RAY_DIR = {x: 0, y: -1, z: 0};
const COLLISION_GROUP = 0x00010001;

/**
 * Probe ground detection using two ShapeCast queries.
 * @param {Object|null} pos - {x, y, z} player position (plain numbers)
 * @param {Function} castShape - Rapier castShape function (injected)
 * @param {Object} shape - Ground check shape (e.g. rapier.Ball(0.3))
 * @param {Object} excludeBody - Rigid body to exclude from cast
 * @returns {{currentlyGrounded: boolean, veryCloseToGround: boolean}}
 */
export function probeGround(pos, castShape, shape, excludeBody) {
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) {
        return {currentlyGrounded: false, veryCloseToGround: false};
    }

    let currentlyGrounded = false;
    let veryCloseToGround = false;

    try {
        // 1. Glue Sensor: Keeps physics stable
        const glueHit = castShape(
            pos,
            SHAPE_ROTATION,
            RAY_DIR,
            shape,
            0.0,
            GLUE_DISTANCE,
            true,
            null,
            COLLISION_GROUP,
            null,
            excludeBody
        );
        currentlyGrounded = glueHit !== null;

        // 2. Impact Sensor: Triggers landing animation earlier
        const impactHit = castShape(
            pos,
            SHAPE_ROTATION,
            RAY_DIR,
            shape,
            0.0,
            IMPACT_DISTANCE,
            true,
            null,
            COLLISION_GROUP,
            null,
            excludeBody
        );
        veryCloseToGround = impactHit !== null;
    } catch {
        // Fallback if castShape fails
        currentlyGrounded = false;
        veryCloseToGround = false;
    }

    return {currentlyGrounded, veryCloseToGround};
}
