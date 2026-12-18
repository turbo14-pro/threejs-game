import {useSlideController} from "./useSlideController.js";

test("returns isSliding=false when no slide input", () => {
    const result = useSlideController({
        slidingInput: false,
        isSliding: false,
        currentlyGrounded: true,
        moving: false,
        walkingInput: false,
        slideCooldown: 0,
        rigidBodyRef: {
            current: {
                translation: () => ({x: 0, y: 0, z: 0}),
                linvel: () => ({x: 0, y: 0, z: 0}),
                setLinvel: () => {},
            },
        },
        playerGroupRef: {current: null},
        delta: 1 / 60,
        powerUp: null,
        audioFlag: () => true,
    });
    expect(result.isSliding).toBe(false);
    expect(result.activateSlide).toBeDefined();
});