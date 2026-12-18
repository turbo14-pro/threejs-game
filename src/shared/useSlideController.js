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

    // Decrement cooldown
    if (state.slideCooldown > 0) {
        state.slideCooldown -= delta;
    }

    // Slide activation logic will go here

    // Slide timer decay logic will go here

    // Slide sound fade logic will go here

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