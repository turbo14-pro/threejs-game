import {usePlayerMovement} from "./usePlayerMovement.js";

// Mock the game store and gamepad
vi.mock("../../store/useGameStore", () => ({
    useGameStore: vi.fn(),
    useShallow: vi.fn(),
}));

vi.mock("../../hooks/useGamepad.js", () => ({
    useGamepad: () => ({
        poll: vi.fn(),
    }),
}));

describe("usePlayerMovement", () => {
    const createMockKeyboardControls = () => ({
        forward: false,
        backward: false,
        left: false,
        right: false,
        walk: false,
        jump: false,
        slide: false,
        dash: false,
    });

    const createMockGamepad = () => ({
        axes: {lx: 0, ly: 0, rx: 0, ry: 0, rt: 0, rtPressed: false},
        buttons: [
            {pressed: false},
            {pressed: false},
            {pressed: false},
            {pressed: false},
            {pressed: false},
            {pressed: false},
            {pressed: false},
            {pressed: false},
            {pressed: false},
            {pressed: false},
        ],
        edges: [],
    });

    beforeEach(() => {
        vi.clearAllMocks();
    });

    test("returns default input when no inputs are active", () => {
        const result = usePlayerMovement({
            keys: createMockKeyboardControls(),
            gamepad: createMockGamepad(),
        });
        expect(result.moveInput).toEqual({
            w: 0,
            a: 0,
            s: 0,
            d: 0,
            mobileInputX: 0,
            mobileInputY: 0,
            gpAxesLx: 0,
            gpAxesLy: 0,
        });
        expect(result.walkingInput).toBe(false);
        expect(result.jumpingInput).toBe(false);
        expect(result.slidingInput).toBe(false);
        expect(result.dashInput).toBe(false);
    });

    test("computes moveInput from keyboard WASD input", () => {
        const result = usePlayerMovement({
            keys: {
                forward: true,
                backward: false,
                left: false,
                right: true,
                walk: false,
                jump: false,
                slide: false,
                dash: false,
            },
            gamepad: createMockGamepad(),
        });
        // right=1 → d=1, left=0 → a=0 (A+D don't cancel; right and left are independent)
        expect(result.moveInput.w).toBe(1); // forward
        expect(result.moveInput.a).toBe(0); // no left press
        expect(result.moveInput.s).toBe(0); // no backward
        expect(result.moveInput.d).toBe(1); // right press
        expect(result.walkingInput).toBe(false);
    });

    test("applies walk state when walk key is pressed", () => {
        const result = usePlayerMovement({
            keys: {
                forward: true,
                backward: false,
                left: false,
                right: false,
                walk: true,
                jump: false,
                slide: false,
                dash: false,
            },
            gamepad: createMockGamepad(),
        });
        expect(result.walkingInput).toBe(true);
    });

    test("computes move from gamepad left stick", () => {
        const result = usePlayerMovement({
            keys: createMockKeyboardControls(),
            gamepad: {
                axes: {lx: 0.5, ly: 0, rx: 0, ry: 0, rt: 0, rtPressed: false},
                buttons: [
                    {pressed: false},
                    {pressed: false},
                    {pressed: false},
                    {pressed: false},
                    {pressed: false},
                    {pressed: false},
                    {pressed: false},
                    {pressed: false},
                    {pressed: false},
                    {pressed: false},
                ],
                poll: vi.fn(),
            },
        });
        expect(result.moveInput.gpAxesLx).toBe(0.5);
        expect(result.moving).toBe(true);
    });

    test("dashInput is false when dash key not pressed", () => {
        const result = usePlayerMovement({
            keys: {
                forward: false,
                backward: false,
                left: false,
                right: false,
                walk: false,
                jump: false,
                slide: false,
                dash: false,
            },
            gamepad: createMockGamepad(),
        });
        expect(result.dashInput).toBe(false);
    });

    test("dashInput is true when dash key pressed", () => {
        const result = usePlayerMovement({
            keys: {
                forward: false,
                backward: false,
                left: false,
                right: false,
                walk: false,
                jump: false,
                slide: false,
                dash: true,
            },
            gamepad: createMockGamepad(),
        });
        expect(result.dashInput).toBe(true);
    });

    test("jumpingInput is triggered by jump key", () => {
        const result = usePlayerMovement({
            keys: {
                forward: false,
                backward: false,
                left: false,
                right: false,
                walk: false,
                jump: true,
                slide: false,
                dash: false,
            },
            gamepad: createMockGamepad(),
        });
        expect(result.jumpingInput).toBe(true);
    });

    test("slidingInput is triggered by slide key", () => {
        const result = usePlayerMovement({
            keys: {
                forward: false,
                backward: false,
                left: false,
                right: false,
                walk: false,
                jump: false,
                slide: true,
                dash: false,
            },
            gamepad: createMockGamepad(),
        });
        expect(result.slidingInput).toBe(true);
    });

    test("walkingInput reflects walk key state", () => {
        const result = usePlayerMovement({
            keys: {
                forward: true,
                backward: false,
                left: false,
                right: false,
                walk: true,
                jump: false,
                slide: false,
                dash: false,
            },
            gamepad: createMockGamepad(),
        });
        expect(result.walkingInput).toBe(true);
    });
});
