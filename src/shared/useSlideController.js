import {soundManager} from "../utils/SoundManager.js";

/**
 * useSlideController - Pure function for slide state machine integration
 * Extracts slide logic from PlayerController for testability and reuse.
 * State is passed in/out rather than using React hooks for testability.
 */
export function useSlideController({
    slidingInput,
    isSliding,
    currentlyGrounded,
    moving,
    walkingInput,
    slideCooldown,
    rigidBodyRef,
    playerGroupRef,
    delta,
    powerUp,
    audioFlag,
    soundManager: soundManagerParam,
    // State fields passed in for persistence across calls
    slideTimer = 0,
    intendedSlideDuration = 0.6,
    slideSoundRef = null,
    slideFadeRef = false,
} = {}) {
    // Initialize state if not provided
    const state = {
        isSliding: isSliding ?? false,
        slideCooldown: slideCooldown ?? 0,
        slideTimer: slideTimer ?? 0,
        intendedSlideDuration: intendedSlideDuration ?? 0.6,
        slideSoundRef: slideSoundRef ?? null,
        slideFadeRef: slideFadeRef ?? false,
        activateSlide: false,
    };

    const sm = soundManagerParam || soundManager;

    // Decrement cooldown
    if (state.slideCooldown > 0) {
        state.slideCooldown -= delta;
    }

    // Slide activation (rising edge + conditions)
    if (slidingInput && !state.isSliding && currentlyGrounded && moving && !walkingInput && state.slideCooldown <= 0) {
        state.isSliding = true;
        state.activateSlide = true;

        // Tie slide duration to horizontal velocity — if blocked by an obstacle
        // (low velocity), the slide is very brief. If moving freely, full duration.
        const slideStartVel = rigidBodyRef.current.linvel();
        const slideHSpeed = Math.sqrt(slideStartVel.x * slideStartVel.x + slideStartVel.z * slideStartVel.z);
        // Scale slide duration: 0.1s at low speed, up to 0.6s at full speed
        const slideDuration = Math.max(0.1, Math.min(0.6, slideHSpeed / 10));
        state.slideTimer = slideDuration;
        state.intendedSlideDuration = slideDuration;

        // Add a burst of speed (direction * 1.5)
        // Ensure we don't carry upward momentum when starting a slide
        const curVel = rigidBodyRef.current.linvel();
        const safeCurX = Number.isFinite(curVel.x) ? curVel.x : 0;
        const safeCurY = Number.isFinite(curVel.y) ? curVel.y : 0;
        const safeCurZ = Number.isFinite(curVel.z) ? curVel.z : 0;
        rigidBodyRef.current.setLinvel({x: safeCurX, y: Math.min(safeCurY, 0), z: safeCurZ}, true);
        // Force player down a little to stay close to ground
        rigidBodyRef.current.setLinvel({x: safeCurX, y: -5, z: safeCurZ}, true);

        // Play slide sound if audioFlag allows
        const slideFlag = audioFlag("slideSound");
        if (slideFlag) {
            // Release any existing slide sound so a fresh one plays on every slide start.
            if (state.slideSoundRef) {
                try {
                    sm.release(state.slideSoundRef);
                } catch {}
                state.slideSoundRef = null;
            }
            state.slideSoundRef = sm.playPositional("slide", playerGroupRef.current, 1.0, 5, 1.0, 50, false);
        }
    }

    // Slide timer decay and end logic (runs after activation so new slides can expire in same frame)
    if (state.isSliding) {
        state.slideTimer -= delta;
        if (state.slideTimer <= 0 || !currentlyGrounded) {
            state.isSliding = false;
            // Set slide cooldown to prevent spamming when blocked by an obstacle.
            // Cooldown scales with how brief the slide was — short slides (blocked)
            // get a shorter cooldown, full slides get a longer one.
            state.slideCooldown = Math.max(0.3, state.intendedSlideDuration / 2);

            // Start rapid fade-out of the slide sound when sliding stops.
            if (audioFlag("slideSound") && state.slideSoundRef) {
                state.slideFadeRef = true;
            }
        }
    }

    // Rapid fade-out of the slide sound — runs every frame until volume reaches 0.
    // Gated by slideFadeRef (not isSliding) so the fade continues across frames
    // after setIsSliding(false) has been called.
    if (state.slideFadeRef && state.slideSoundRef) {
        if (!audioFlag("slideSound")) {
            try {
                sm.release(state.slideSoundRef);
            } catch {}
            state.slideSoundRef = null;
            state.slideFadeRef = false;
        } else {
            try {
                // THREE.Audio uses .volume property, not .getVolume() method
                // Rapid fade: drop volume by ~5 per second (0.05 per 10ms frame)
                const cur = Number.isFinite(state.slideSoundRef.volume) ? state.slideSoundRef.volume : 1.0;
                const next = Math.max(0, cur - 6 * delta);
                if (Number.isFinite(next)) {
                    state.slideSoundRef.volume = next;
                }

                if (next <= 0.01) {
                    // Defer the detach — an inline parent.remove() here splices
                    // the children array while three is traversing it.
                    try {
                        sm.release(state.slideSoundRef);
                    } catch {}
                    state.slideSoundRef = null;
                    state.slideFadeRef = false;
                }
            } catch {
                try {
                    sm.release(state.slideSoundRef);
                } catch {}
                state.slideSoundRef = null;
                state.slideFadeRef = false;
            }
        }
    } else if (state.slideSoundRef && !audioFlag("slideSound")) {
        try {
            sm.release(state.slideSoundRef);
        } catch {}
        state.slideSoundRef = null;
    }

    return {
        isSliding: state.isSliding,
        slideCooldown: state.slideCooldown,
        slideTimer: state.slideTimer,
        intendedSlideDuration: state.intendedSlideDuration,
        slideSoundRef: state.slideSoundRef,
        slideFadeRef: state.slideFadeRef,
        activateSlide: state.activateSlide,
    };
}
