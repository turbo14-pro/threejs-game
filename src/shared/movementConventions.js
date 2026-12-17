/**
 * Movement Conventions Adapter
 * Single source of truth for rotation ↔ direction mapping.
 * Fixes the critical seam where 3 divergent mappings existed with zero adapters.
 */

export const MOVEMENT_CONVENTION = {
  /**
   * World direction (dx, dz) → camera rotation for physics
   * Used by bot steering to convert target direction to camRot
   */
  worldDirToCamRot: (dx, dz) => Math.atan2(-dx, -dz),

  /**
   * Camera rotation → world forward direction
   * Used by characterControl.computeVelocity for player movement
   * Forward = negative Z (Three.js convention)
   */
  camRotToWorldForward: (rot) => ({ x: -Math.sin(rot), z: -Math.cos(rot) }),

  /**
   * Camera rotation → world right direction
   * Used for strafing calculations
   */
  camRotToWorldRight: (rot) => ({ x: Math.cos(rot), z: -Math.sin(rot) }),
};