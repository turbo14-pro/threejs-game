/**
 * Shared Character Control Module
 *
 * Extracts reusable character control logic from PlayerController.jsx
 * for use by PlayerController, BotPlayer, and RemotePlayer.
 *
 * Provides a single source of truth for character movement and state.
 * All functions are pure where possible and accept explicit parameters.
 *
 * Export structure: All functions are also available as named exports,
 * and the entire module can be imported as { characterControl } object.
 */

// ============================================
// MOVEMENT HANDLING
// ============================================

/**
 * Calculate movement direction from input keys
 * @param {Object} keys - Keyboard state {forward, backward, left, right, walk, jump, slide, dash}
 * @param {number} moveX - X component from gamepad/keyboard
 * @param {number} moveZ - Z component from gamepad/keyboard
 * @returns {Object} { direction: THREE.Vector3, moving: boolean }
 */
function calculateMovementDirection(keys, moveX, moveZ) {
    const frontVector = new THREE.Vector3(0, 0, moveZ);
    const sideVector = new THREE.Vector3(-moveX, 0, 0);
    const direction = new THREE.Vector3();
    direction.subVectors(frontVector, sideVector);
    const moving = direction.lengthSq() > 0.01;
    return {direction, moving};
}

/**
 * Calculate speed based on walking state and power-ups
 * @param {boolean} walkingInput - Whether walking is active
 * @param {Object} powerUp - Current power-up {category, rarity}
 * @param {Object} baseline - Player baseline config
 * @returns {number} Speed in units/sec
 */
function calculateSpeed(walkingInput, powerUp, baseline, isSliding = false) {
    const hasSpeedPowerUp = powerUp?.category === "speed";
    const speedMultiplier = hasSpeedPowerUp ? getPowerUpEffect("speed", powerUp.rarity, "speedMultiplier") : 1;

    const slideSpeed = baseline.movement.slideSpeed;
    return isSliding
        ? slideSpeed * speedMultiplier
        : (walkingInput ? baseline.movement.walkSpeed : baseline.movement.sprintSpeed) * speedMultiplier;
}

/**
 * Check if player is grounded using shape cast
 * @param {Object} playerPos - Position {x, y, z}
 * @param {Object} rapier - Rapier physics engine
 * @param {Object} playerGroupRef - Player group reference
 * @returns {boolean} Whether player is grounded
 */
function checkGrounded(playerPos, rapier, playerGroupRef) {
    if (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.y) || !Number.isFinite(playerPos.z)) {
        return false;
    }

    if (!playerGroupRef?.current?.userData?._groundShape) {
        if (playerGroupRef?.current) {
            playerGroupRef.current.userData._groundShape = new rapier.Ball(0.3);
        }
    }

    if (!playerGroupRef?.current?.userData?._groundShape) {
        return false;
    }

    const groundShape = playerGroupRef.current.userData._groundShape;
    const shapeRotation = {w: 1.0, x: 0.0, y: 0.0, z: 0.0};
    const rayDirG = {x: 0, y: -1, z: 0};

    try {
        const glueHit = rapier.world.castShape(
            playerPos,
            shapeRotation,
            rayDirG,
            groundShape,
            0.0,
            2.6,
            true,
            null,
            0x00010001,
            null,
            playerGroupRef.current?.rigidBody
        );
        return glueHit !== null;
    } catch {
        return false;
    }
}

// Import THREE for vector math in shared functions
import * as THREE from "three";
import {debugLog} from "../utils/debugLog";

// Export all functions as a characterControl object for default import style
const characterControl = {
    calculateMovementDirection,
    calculateSpeed,
    checkGrounded,
    processInput,
    executeSlide,
    executeDash,
    executeJump,
};

// Export named exports for direct imports (only functions NOT in the object)
export {characterControl};
export default characterControl;

// ============================================
// PHYSICS UPDATES
// ============================================

/**
 * Apply impulse to physics body
 * @param {Object} rigidBodyRef - Rapier rigid body ref
 * @param {Object} impulse - Impulse vector {x, y, z}
 */
export function applyImpulse(rigidBodyRef, impulse) {
    if (!rigidBodyRef.current) return;
    rigidBodyRef.current.applyImpulse({x: impulse.x, y: impulse.y, z: impulse.z}, true);
}

/**
 * Set linear velocity on physics body
 * @param {Object} rigidBodyRef - Rapier rigid body ref
 * @param {Object} vel - Velocity vector {x, y, z}
 */
export function setLinearVelocity(rigidBodyRef, vel) {
    if (!rigidBodyRef.current) return;
    rigidBodyRef.current.setLinvel({x: vel.x, y: vel.y, z: vel.z}, true);
}

/**
 * Set translation on physics body with NaN safety
 * @param {Object} rigidBodyRef - Rapier rigid body ref
 * @param {Object} translation - Translation {x, y, z}
 * @param {boolean} - Whether to wake the body
 */
export function setTranslation(rigidBodyRef, translation, wake = true) {
    if (!rigidBodyRef.current) return;

    const t = {
        x: Number.isFinite(translation.x) ? translation.x : 0,
        y: Number.isFinite(translation.y) ? translation.y : 103,
        z: Number.isFinite(translation.z) ? translation.z : 0,
    };

    rigidBodyRef.current.setTranslation(t, wake);
}

/**
 * Sanitize teleport target to prevent NaN corruption
 * @param {Object} t - Target {x, y, z}
 * @param {number} bounds.x - Max X bound
 * @param {number} bounds.yMin - Min Y bound
 * @param {number} bounds.yMax - Max Y bound
 * @param {number} bounds.z - Max Z bound
 * @returns {Object|null} Sanitized target or null
 */
export function sanitizeTeleportTarget(t, {x = 290, yMin = -50, yMax = 400, z = 290} = {}) {
    if (!t) return null;
    const xVal = Number(t.x),
        yVal = Number(t.y),
        zVal = Number(t.z);
    if (!Number.isFinite(xVal) || !Number.isFinite(yVal) || !Number.isFinite(zVal)) return null;
    return {
        x: Math.max(-x, Math.min(x, xVal)),
        y: Math.max(yMin, Math.min(yMax, yVal)),
        z: Math.max(-z, Math.min(z, zVal)),
    };
}

/**
 * Snap translation to plain numbers for safe reading
 * @param {Object} t - Translation from Rapier
 * @returns {Object|null} Sanitized translation or null
 */
export function snapTranslation(t) {
    if (!t) return null;
    try {
        const x = Number(t.x),
            y = Number(t.y),
            z = Number(t.z);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
        return {x, y, z};
    } catch {
        return null;
    }
}

// ============================================
// STATE SYNCHRONIZATION
// ============================================

/**
 * Update player position in game store
 * @param {Object} store - Zustand game store
 * @param {Object} pos - Position {x, y, z}
 */
export function updatePlayerPosition(store, pos) {
    if (store && store.setPlayerPosition) {
        store.setPlayerPosition(pos);
    }
}

/**
 * Update player world position in power-up coin module
 * @param {Object} pos - Position {x, y, z}
 */
export function setLocalPlayerWorldPos(pos) {
    // This would be imported from PowerUpCoin module
    // import { setLocalPlayerWorldPos } from "../World/items/PowerUpCoin.jsx";
}

/**
 * Update power-up state
 * @param {Object} store - Zustand game store
 */
export function updatePowerUp(store) {
    if (store && store.clearPowerUp) {
        store.clearPowerUp();
    }
}

/**
 * Check power-up expiration
 * @param {Object} store - Zustand game store
 * @returns {boolean} Whether power-up expired
 */
export function checkPowerUpExpiration(store) {
    const powerUp = store?.getState?.()?.powerUp;
    if (powerUp && Date.now() >= powerUp.expiresAt) {
        if (store.clearPowerUp) store.clearPowerUp();
        return true;
    }
    return false;
}

// ============================================
// SLIDE LOGIC
// ============================================

/**
 * Execute slide logic
 * @param {Object} input - Input state {slide, walk, jump, moveX, moveZ}
 * @param {Object} state - Player state {isSliding, currentlyGrounded, moving, slideCooldown, etc.}
 * @param {Object} rigidBodyRef - Rapier rigid body ref
 * @param {Object} soundManager - Sound manager instance
 * @param {Object} playerGroupRef - Player group ref
 * @param {Function} setIsSliding - React state setter
 * @param {Function} audioFlag - Audio flag checker
 * @returns {Object} Updated state
 */
export function executeSlide(
    input,
    state,
    rigidBodyRef,
    soundManager,
    playerGroupRef,
    setIsSliding,
    audioFlag,
    rotationY
) {
    const {slide, walk, jump, moveX, moveZ, walkingInput} = input;
    const {
        isSliding: currentIsSliding,
        currentlyGrounded,
        moving,
        slideCooldown,
        intendedSlideDuration,
        slideSoundRef,
        slideFadeRef,
    } = state;

    // Modified direction vector that accounts for slide physics
    // This will be used by the main physics loop to preserve slide velocity
    const isCurrentlySliding = currentIsSliding;
    let modifiedDirection = new THREE.Vector3(moveX, 0, moveZ);

    // Embed speed boost into modifiedDirection (persists across 30Hz physics ticks)
    // By scaling modifiedDirection with the actual horizontal speed magnitude,
    // the 50% boost survives the physics tick overwrite
    // Use the same strategy as PlayerController: input direction × speed × rotation
    // walkSpeed = 4, sprintSpeed = 35 from PLAYER_BASELINE
    // rotationY is the player's Y rotation from the game state
    const walkSpeed = 4;
    const sprintSpeed = 35;
    const isWalking = /* check if walking */ false; // TODO: determine from game state
    const speed = isWalking ? walkSpeed : sprintSpeed;

    // Calculate hSpeed the same way PlayerController does:
    // hSpeed = |input direction| × speed
    // moveX and moveZ are binary inputs (-1, 0, 1)
    const inputLength = Math.sqrt(moveX * moveX + moveZ * moveZ);
    const hSpeed = inputLength > 0 ? inputLength * speed : 0;

    if (isCurrentlySliding) {
        if (hSpeed > 0) {
            // Use input direction with boost - this preserves the slide direction
            // and embeds the actual speed magnitude so it persists across physics ticks
            // Apply rotation the same way PlayerController does:
            // direction.normalize().multiplyScalar(speed).applyAxisAngle(upAxis, rotationY.current
            const inputDir = new THREE.Vector3(moveX, 0, moveZ).normalize();
            const boostedSpeed = hSpeed;
            // Apply rotation via axis angle
            const rotatedDir = inputDir.clone();
            rotatedDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), rotationY);
            modifiedDirection = new THREE.Vector3(rotatedDir.x * boostedSpeed, 0, rotatedDir.z * boostedSpeed);
        } else {
            // No input direction - use input direction with boost scale
            // During slide, moveX is clamped to 0, so only moveZ matters for forward/backward
            modifiedDirection = new THREE.Vector3(0, 0, moveZ * 1.5);
        }
    }

    // Decay slide cooldown
    if (slideCooldown.current > 0) slideCooldown.current -= 0.016; // approximate delta

    if (slide && !currentIsSliding && currentlyGrounded && moving && !walkingInput && slideCooldown.current <= 0) {
        setIsSliding(true);

        // Calculate slide duration based on horizontal velocity
        const slideStartVel = rigidBodyRef.current.linvel();
        const slideHSpeed = Math.sqrt(slideStartVel.x * slideStartVel.x + slideStartVel.z * slideStartVel.z);
        const slideDuration = Math.max(2, slideHSpeed / 20);
        slideCooldown.current = slideDuration;
        intendedSlideDuration.current = slideDuration;

        // Play slide sound if enabled
        if (slideSoundRef.current) {
            // stopLoopSound(slideSoundRef); // Would be called by caller
            slideSoundRef.current = soundManager.playPositional(
                "slide",
                playerGroupRef.current,
                1.0,
                5,
                1.0,
                50,
                false
            );
        }
    }

    if (currentIsSliding) {
        // Decay slide cooldown
        slideCooldown.current -= 0.016; // approximate delta
        debugLog("slide"), "slideCooldown: " + Math.round(slideCooldown.current);
        if (slideCooldown.current <= 0 || !currentlyGrounded) {
            setIsSliding(false);
            slideCooldown.current = Math.max(0.3, intendedSlideDuration.current / 2);

            // Fade out slide sound
            if (audioFlag("slideSound") && slideSoundRef.current) {
                slideFadeRef.current = true;
            }
        }
    }

    // Return isSliding state: true if we just started sliding, otherwise currentIsSliding
    const isSlidingResult = slide && !currentIsSliding && currentlyGrounded && moving && !walkingInput && slideCooldown.current <= 0 ? true : currentIsSliding;

    // Rapid fade-out of slide sound
    if (slideFadeRef.current && slideSoundRef.current) {
        if (!audioFlag("slideSound")) {
            // stopLoopSound(slideSoundRef);
            slideSoundRef.current = null;
            slideFadeRef.current = false;
        } else {
            try {
                const cur = Number.isFinite(slideSoundRef.current.volume) ? slideSoundRef.current.volume : 1.0;
                const next = Math.max(0, cur - 6 * 0.016);
                slideSoundRef.current.volume = next;

                if (next <= 0.01) {
                    // stopLoopSound(slideSoundRef);
                    slideSoundRef.current = null;
                    slideFadeRef.current = false;
                }
            } catch {
                // stopLoopSound(slideSoundRef);
                slideSoundRef.current = null;
                slideFadeRef.current = false;
            }
        }
    } else if (slideSoundRef.current && !audioFlag("slideSound")) {
        // stopLoopSound(slideSoundRef);
        slideSoundRef.current = null;
    }

    // Return modifiedDirection so the main physics loop can preserve slide velocity changes
    // This embeds the speed boost so it persists across physics ticks (30Hz)
    return {isSliding: isSlidingResult, slideCooldown, intendedSlideDuration, slideFadeRef, modifiedDirection};
}

// ============================================
// DASH LOGIC
// ============================================

/**
 * Execute dash logic
 * @param {Object} input - Input state with dash flag
 * @param {Object} state - Player state {isDashing, dashCooldown, etc.}
 * @param {Object} rigidBodyRef - Rapier rigid body ref
 * @param {Object} soundManager - Sound manager instance
 * @param {Object} playerGroupRef - Player group ref
 * @param {Function} canUseDash - Function to check if dash can be used
 * @param {Function} getDashConfig - Function to get dash config
 * @param {Function} setDashBlur - Function to set dash blur state
 * @param {Function} triggerRipple - Function to trigger ripple effect
 * @returns {Object} Updated state
 */
export function executeDash(
    input,
    state,
    rigidBodyRef,
    soundManager,
    playerGroupRef,
    canUseDash,
    getDashConfig,
    setDashBlur,
    triggerRipple
) {
    const {dash} = input;
    const {isDashing, dashCooldown, powerUp} = state;

    const dashInput = dash;
    const dashPowerUp = powerUp;

    if (dashInput && !isDashing && dashCooldown <= 0 && canUseDash(dashPowerUp)) {
        isDashing.current = true;

        // Store dash start position
        dashStartPos.current.copy(rigidBodyRef.current.translation());

        // Store dash direction in camera forward (flat on XZ)
        dashDir.current = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotationY.current);

        // Lock player visual rotation to face dash direction
        targetRotationY.current = Math.atan2(dashDir.current.x, dashDir.current.z);
        if (playerGroupRef.current) {
            const targetQuat = new THREE.Quaternion().setFromAxisAngle(
                new THREE.Vector3(0, 1, 0),
                targetRotationY.current
            );
            playerGroupRef.current.quaternion.copy(targetQuat);
        }

        // Snap pre-dash velocity to zero
        rigidBodyRef.current.setLinvel({x: 0, y: rigidBodyRef.current.linvel().y, z: 0}, true);

        // Enable radial blur
        setDashBlur(true);

        // Trigger ripple effect
        triggerRipple();

        // Trigger dash sound
        if (dashSoundRef.current) {
            stopLoopSound(dashSoundRef);
            dashSoundRef.current = null;
        }
        dashSoundRef.current = soundManager.playPositional("dash", playerGroupRef.current, 1.0, 5, 1.0, 50, false);
    }

    if (isDashing) {
        const vel = rigidBodyRef.current.linvel();
        const hSpeed = Math.sqrt(vel.x * vel.x + vel.z * vel.z);
        const dashConfig = getDashConfig(powerUp?.rarity);
        const currentPos = rigidBodyRef.current.translation();
        const travelDistance = Math.sqrt(
            (currentPos.x - dashStartPos.current.x) ** 2 + (currentPos.z - dashStartPos.current.z) ** 2
        );

        if (shouldEndDash({travelDistance, maxDistance: dashConfig.maxDistance, hSpeed})) {
            isDashing.current = false;
            setDashBlur(false);
            rigidBodyRef.current.setLinvel({x: 0, y: vel.y, z: 0}, true);
            debugLog("dash", "DASH ENDED");

            // Fade out dash sound
            if (dashSoundRef.current) {
                dashFadeRef.current = true;
            }
        }
    }

    // Rapid fade-out of dash sound
    if (dashFadeRef.current && dashSoundRef.current) {
        try {
            const cur = Number.isFinite(dashSoundRef.current.volume) ? dashSoundRef.current.volume : 1.0;
            const next = Math.max(0, cur - 6 * 0.016);
            dashSoundRef.current.volume = next;

            if (next <= 0.01) {
                // stopLoopSound(dashSoundRef);
                dashSoundRef.current = null;
                dashFadeRef.current = false;
            }
        } catch {
            // stopLoopSound(dashSoundRef);
            dashSoundRef.current = null;
            dashFadeRef.current = false;
        }
    } else if (dashSoundRef.current && !dashFadeRef.current) {
        // Dash is still active - let it play
    }

    return {isDashing, dashCooldown, dashFadeRef};
}

// ============================================
// JUMP LOGIC
// ============================================

/**
 * Execute jump logic
 * @param {boolean} jumpingInput - Whether jump input is active
 * @param {boolean} currentlyGrounded - Whether player is on ground
 * @param {boolean} veryCloseToGround - Whether player is very close to ground
 * @param {number} currentVelocityY - Current vertical velocity
 * @param {Object} jumpPhase - Current jump phase {none, launch, air, land, doublejump}
 * @param {Object} jumpCount - Current jump count state
 * @param {number} maxJumps - Maximum allowed jumps
 * @param {Object} animConfig - Animation configuration
 * @returns {Object} Updated jump state
 */
export function executeJump(
    jumpingInput,
    currentlyGrounded,
    veryCloseToGround,
    currentVelocityY,
    jumpPhase,
    jumpCount,
    maxJumps,
    animConfig
) {
    let currentPhase = jumpPhase;
    let newJumpCount = jumpCount;

    if (currentlyGrounded) {
        newJumpCount = 0; // Reset jump count on grounded

        // Landing detection
        if ((jumpPhase === "air" || jumpPhase === "doublejump") && currentVelocityY <= 0.1 && veryCloseToGround) {
            currentPhase = "land";
        }

        if (currentPhase === "land" || currentPhase === "none") {
            if (jumpingInput && Math.abs(currentVelocityY) < 2.0 && animConfig) {
                currentPhase = "launch";
                newJumpCount = 1;
            }
        }
    } else {
        // Air control
        if (jumpPhase === "none" && newJumpCount < maxJumps && jumpingInput) {
            currentPhase = "launch";
            newJumpCount++;
        }

        // Double jump
        if (jumpPhase === "launch" && newJumpCount < maxJumps && jumpingInput && currentVelocityY < 0) {
            currentPhase = "doublejump";
            newJumpCount++;
        }

        // Land from air/doublejump
        if ((jumpPhase === "air" || jumpPhase === "doublejump") && currentVelocityY <= 0.1 && veryCloseToGround) {
            currentPhase = "land";
        }
    }

    return {currentPhase, newJumpCount};
}

// ============================================
// INPUT PROCESSING
// ============================================

/**
 * Process input from keyboard, gamepad, and mobile
 * @param {Object} keys - Keyboard state
 * @param {Object} gp - Gamepad state or null
 * @param {Object} mobileInput - Mobile input state
 * @returns {Object} Processed input {moveX, moveZ, walkingInput, jumpingInput, slidingInput, dashInput}
 */
export function processInput(keys, gp, mobileInput) {
    const finiteNum = (v) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
    };

    let moveX, moveZ, walkingInput, jumpingInput, slidingInput;
    const isDashing = false; // Would be checked from state
    const menuOpen = false; // Would be checked from store

    if (isDashing || menuOpen) {
        moveX = 0;
        moveZ = 0;
        walkingInput = false;
        jumpingInput = false;
        slidingInput = false;
    } else {
        moveX =
            (keys.right ? 1 : 0) - (keys.left ? 1 : 0) + finiteNum(mobileInput.x) + (gp ? finiteNum(gp.axes.lx) : 0);
        moveZ =
            (keys.backward ? 1 : 0) -
            (keys.forward ? 1 : 0) -
            finiteNum(mobileInput.y) +
            (gp ? finiteNum(gp.axes.ly) : 0);
        if (!Number.isFinite(moveX)) moveX = 0;
        if (!Number.isFinite(moveZ)) moveZ = 0;
        walkingInput = !!(keys.walk || mobileInput.walk || (gp && gp.buttons[6] && gp.buttons[6].pressed));
        jumpingInput = !!(keys.jump || mobileInput.jump || (gp && gp.buttons[2] && gp.buttons[2].pressed));
        slidingInput = !!(keys.slide || mobileInput.slide || (gp && gp.buttons[7] && gp.buttons[7].pressed));
        // Clamp moveX to 0 during slide to let slide physics control lateral movement
        if (slidingInput) moveX = 0;
    }

    const dashInput = !!(keys.dash || mobileInput.dash || (gp && gp.buttons[1] && gp.buttons[1].pressed));

    return {moveX, moveZ, walkingInput, jumpingInput, slidingInput, dashInput};
}

/**
 * Convert server snapshot data to processInput keys format.
 * Derives forward/back/left/right from server position/rotation/velocity.
 * Enables RemotePlayer to use characterControl.processInput consistently.
 * @param {Object} serverData - Server snapshot {pos: [x,y,z], rot: number, vel: [x,y,z]}
 * @returns {Object} keys {forward, backward, left, right, walk, jump, slide, dash}
 */
export function keysFromServerData(serverData) {
    const {pos, rot, vel} = serverData;
    const finiteNum = (v) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
    };

    // Derive movement direction from velocity
    const moveX = finiteNum(vel[0]) > 0 ? 1 : finiteNum(vel[0]) < 0 ? -1 : 0;
    const moveZ = finiteNum(vel[2]) > 0 ? 1 : finiteNum(vel[2]) < 0 ? -1 : 0;

    // Determine forward/back based on rotation and movement direction
    const forward = Math.cos(rot) * moveZ + Math.sin(rot) * moveX > 0;

    return {
        forward,
        backward: !forward,
        left: -moveX > 0,
        right: -moveX < 0,
        walk: false,
        jump: finiteNum(vel[1]) > 0.1, // jumping if vertical velocity is positive
        slide: false,
        dash: false,
    };
}

// Export helper functions used internally
function footstepRate(hSpeed, referenceSpeed) {
    const r = referenceSpeed > 0 ? hSpeed / referenceSpeed : 1.0;
    return Math.max(0.5, Math.min(2.0, r));
}

function shouldEndDash({travelDistance, maxDistance, hSpeed}) {
    // Simplified: end dash if max distance traveled or speed dropped significantly
    return travelDistance >= maxDistance || hSpeed < 1.0;
}

function getPowerUpEffect(effect, rarity, key) {
    // Placeholder - would import from playerConfig
    const effects = {
        speed: {
            multiplier: 1.5,
            jumpHeight: 1.2,
            slideSpeed: 1.3,
        },
    };
    return (effects[effect] && effects[effect][key]) || 1;
}

function getDashConfig(powerUpRarity) {
    // Placeholder - would import from playerConfig
    return {
        maxDistance: 20,
        cooldown: 2,
        ...(powerUpRarity && {maxDistance: 20 + powerUpRarity * 5, cooldown: 2 - powerUpRarity * 0.5}),
    };
}

function getMaxJumps(powerUp) {
    // Placeholder - would import from playerConfig
    return powerUp ? 2 : 1;
}
