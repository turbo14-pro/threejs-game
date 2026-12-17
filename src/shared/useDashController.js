import { canUseDash, getDashConfig, shouldEndDash } from "../config/playerConfig.js";
import { soundManager } from "../utils/SoundManager.js";

/**
 * useDashController - Pure function for dash state machine integration
 * Extracts dash logic from PlayerController for testability and reuse.
 * State is passed in/out rather than using React hooks for testability.
 */
export function useDashController({
    dashInput,
    prevDashInput,
    isDashing,
    dashCooldown,
    rotationY,
    rigidBodyRef,
    playerGroupRef,
    delta,
    powerUp,
    setDashBlur,
    triggerRipple,
    soundManager: soundManagerParam,
    audioFlag,
    // State fields passed in for persistence across calls
    dashDir,
    dashStartPos,
    dashSoundRef,
    dashFadeRef,
    isDashingVisual,
} = {}) {
    // Initialize state if not provided
    const state = {
        isDashing: isDashing ?? false,
        dashCooldown: dashCooldown ?? 0,
        prevDashInput: prevDashInput ?? false,
        dashDir: dashDir ?? { x: 0, y: 0, z: 0 },
        dashStartPos: dashStartPos ?? { x: 0, y: 0, z: 0 },
        dashSoundRef: dashSoundRef ?? null,
        dashFadeRef: dashFadeRef ?? false,
        isDashingVisual: isDashingVisual ?? false,
        activateDash: false,
    };

    // Decrement cooldown
    if (state.dashCooldown > 0) {
        state.dashCooldown -= delta;
    }

    // Dash activation (rising edge + cooldown check + canUseDash)
    if (dashInput && !prevDashInput && !state.isDashing && state.dashCooldown <= 0) {
        if (canUseDash(powerUp)) {
            state.isDashing = true;
            state.isDashingVisual = true;
            state.activateDash = true;
            
            // Store dash direction in camera forward (flat on XZ)
            state.dashDir.x = -Math.sin(rotationY);
            state.dashDir.z = -Math.cos(rotationY);
            state.dashDir.y = 0;
            
            // Store start position for distance tracking
            if (rigidBodyRef.current) {
                const pos = rigidBodyRef.current.translation();
                state.dashStartPos.x = pos.x;
                state.dashStartPos.y = pos.y;
                state.dashStartPos.z = pos.z;
            }
            
            // Lock player visual rotation to face dash direction
            const targetRotationY = Math.atan2(state.dashDir.x, state.dashDir.z);
            
            // Snap pre-dash velocity to zero so dash speed is clean
            if (rigidBodyRef.current) {
                const preDashVel = rigidBodyRef.current.linvel();
                const safePreDashY = Number.isFinite(preDashVel.y) ? preDashVel.y : 0;
                rigidBodyRef.current.setLinvel({ x: 0, y: safePreDashY, z: 0 }, true);
            }
            
            // Trigger radial blur
            if (setDashBlur) {
                setDashBlur(true);
            }
            
            // Trigger ripple
            if (triggerRipple) {
                triggerRipple(0.8);
            }
            
            // Play dash sound
            const sm = soundManagerParam || soundManager;
            if (sm) {
                if (state.dashSoundRef) {
                    // Stop existing sound
                    try { state.dashSoundRef.stop(); } catch {}
                    state.dashSoundRef = null;
                }
                state.dashSoundRef = sm.playPositional("dash", playerGroupRef.current, 1.0, 5, 1.0, 50, false);
            }
        }
    }

    // Dash timer + wall collision stop
    if (state.isDashing) {
        const dashConfig = getDashConfig(powerUp?.rarity);
        const dashVelocity = dashConfig.baseSpeed * dashConfig.speedMultiplier;
        
        // Check if dash should end
        let shouldEnd = false;
        if (rigidBodyRef.current) {
            const currentPos = rigidBodyRef.current.translation();
            const travelDistance = Math.sqrt(
                (currentPos.x - state.dashStartPos.x) ** 2 + 
                (currentPos.z - state.dashStartPos.z) ** 2
            );
            
            const currentVel = rigidBodyRef.current.linvel();
            const hSpeed = Math.sqrt(currentVel.x ** 2 + currentVel.z ** 2);
            
            if (shouldEndDash({ travelDistance, maxDistance: dashConfig.maxDistance, hSpeed })) {
                shouldEnd = true;
            }
        }
        
        if (shouldEnd) {
            state.isDashing = false;
            state.isDashingVisual = false;
            state.dashCooldown = getDashConfig(powerUp?.rarity).cooldown;
            
            if (setDashBlur) {
                setDashBlur(false);
            }
            
            // Start rapid fade-out of the dash sound when dash ends
            if (state.dashSoundRef) {
                state.dashFadeRef = true;
            }
        }
    }

    // Rapid fade-out of the dash sound
    if (state.dashFadeRef && state.dashSoundRef) {
        const cur = Number.isFinite(state.dashSoundRef.volume) ? state.dashSoundRef.volume : 1.0;
        const next = Math.max(0, cur - delta * 5); // fade over ~0.2s
        if (Number.isFinite(next)) {
            state.dashSoundRef.volume = next;
        }
        if (next <= 0) {
            try { state.dashSoundRef.stop(); } catch {}
            state.dashSoundRef = null;
            state.dashFadeRef = false;
        }
    } else if (state.dashSoundRef && !state.dashFadeRef) {
        // Dash is still active and the sound is playing — let it play through
    }

    // Update prevDashInput for next frame
    state.prevDashInput = dashInput;

    // Calculate final velocity when dashing
    let finalX = 0;
    let finalZ = 0;
    if (state.isDashing) {
        const dashConfig = getDashConfig(powerUp?.rarity);
        const dashVelocity = dashConfig.baseSpeed * dashConfig.speedMultiplier;
        finalX = state.dashDir.x * dashVelocity;
        finalZ = state.dashDir.z * dashVelocity;
    }

    return {
        isDashing: state.isDashing,
        isDashingVisual: state.isDashingVisual,
        dashCooldown: state.dashCooldown,
        prevDashInput: state.prevDashInput,
        dashDir: state.dashDir,
        dashStartPos: state.dashStartPos,
        dashSoundRef: state.dashSoundRef,
        dashFadeRef: state.dashFadeRef,
        activateDash: state.activateDash,
        targetRotationY: state.isDashing ? Math.atan2(state.dashDir.x, state.dashDir.z) : null,
        finalX,
        finalZ,
    };
}