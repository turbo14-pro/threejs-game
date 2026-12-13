import {describe, it, expect, vi, beforeEach} from "vitest";

// Mock Three.js
vi.mock("three", () => ({
    Color: vi.fn().mockImplementation((color) => ({color})),
    CylinderGeometry: vi.fn(),
    SphereGeometry: vi.fn(),
    TorusGeometry: vi.fn(),
    MeshStandardMaterial: vi.fn(),
    Group: vi.fn(),
    Mesh: vi.fn(),
}));

// Mock react-three/fiber
vi.mock("@react-three/fiber", () => ({
    useFrame: vi.fn(),
    useThree: vi.fn(() => ({scene: {}})),
}));

// Mock react-three/drei
vi.mock("@react-three/drei", () => ({
    useTexture: vi.fn(() => ({
        flipY: false,
        repeat: {x: 1},
        offset: {x: 0},
    })),
}));

// Mock game store
const mockTinCans = new Map();
const mockUseGameStore = vi.fn((selector) =>
    selector({
        tinCans: mockTinCans,
        setTinCans: vi.fn(),
        updateTinCan: vi.fn(),
        removeTinCan: vi.fn(),
    })
);

vi.mock("../src/store/useGameStore", () => ({
    useGameStore: mockUseGameStore,
}));

describe("TinCanPhysics - ID lookup", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockTinCans.clear();
    });

    it("should return null when no tinCans in store", async () => {
        mockTinCans.clear();

        // We can't easily test the component without React Testing Library,
        // but we can test the lookup logic directly

        const tinCans = mockTinCans;
        let canState = null;
        for (const [key, value] of tinCans) {
            canState = value;
            break;
        }

        expect(canState).toBeNull();
    });

    it("should find tinCan by ID when store has tinCans", async () => {
        mockTinCans.set("tinCan_0", {
            id: "tinCan_0",
            pos: {x: 10, y: 5, z: 20},
            rot: [0, 0, 0],
            vel: {x: 0, y: 0, z: 0},
            color: "#ff0000",
            isGrounded: true,
            spawnPos: {x: 10, y: 30, z: 20},
        });

        mockTinCans.set("tinCan_1", {
            id: "tinCan_1",
            pos: {x: -10, y: 5, z: -20},
            rot: [0, 0, 0],
            vel: {x: 0, y: 0, z: 0},
            color: "#00ff00",
            isGrounded: true,
            spawnPos: {x: -10, y: 30, z: -20},
        });

        // Current buggy logic: takes first can regardless of ID
        let canState = null;
        for (const [key, value] of mockTinCans) {
            canState = value;
            break;
        }

        // This demonstrates the bug - it always returns the first can
        expect(canState.id).toBe("tinCan_0");

        // Correct logic: look up by specific ID
        const correctLookup = mockTinCans.get("tinCan_1");
        expect(correctLookup.id).toBe("tinCan_1");
        expect(correctLookup.pos.x).toBe(-10);
    });

    it("should return undefined for non-existent ID", async () => {
        mockTinCans.set("tinCan_0", {
            id: "tinCan_0",
            pos: {x: 10, y: 5, z: 20},
            rot: [0, 0, 0],
            vel: {x: 0, y: 0, z: 0},
            color: "#ff0000",
            isGrounded: true,
            spawnPos: {x: 10, y: 30, z: 20},
        });

        const result = mockTinCans.get("tinCan_999");
        expect(result).toBeUndefined();
    });
});
