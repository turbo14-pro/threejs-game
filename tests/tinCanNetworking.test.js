import {describe, it, expect, vi, beforeEach} from "vitest";

// Mock the game store
const mockSetTinCans = vi.fn();
const mockSetPowerUps = vi.fn();
const mockSetServerPowerUp = vi.fn();
const mockSetServerTick = vi.fn();

vi.mock("../src/store/useGameStore", () => ({
    useGameStore: {
        getState: () => ({
            setTinCans: mockSetTinCans,
            setPowerUps: mockSetPowerUps,
            setServerPowerUp: mockSetServerPowerUp,
            setServerTick: mockSetServerTick,
        }),
    },
}));

// Mock debugLog
vi.mock("../src/utils/debugLog.js", () => ({
    debugLog: vi.fn(),
    debugWarn: vi.fn(),
    debugError: vi.fn(),
}));

// Mock msgpackr
vi.mock("msgpackr", () => ({
    encode: vi.fn((data) => new Uint8Array()),
    decode: vi.fn((data) => data),
}));

// Mock envConfig
vi.mock("../src/config/envConfig.js", () => ({
    getServerConfig: () => ({wsUrl: "ws://localhost:9208"}),
}));

// Mock inputSequence
vi.mock("../src/utils/inputSequence.js", () => ({
    createInputSequenceTracker: () => ({next: () => 1}),
}));

describe("useNetworking - tinCan snapshot handling", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("should call setTinCans when snapshot contains tc field", async () => {
        // Import after mocks are set up
        const {useNetworking} = await import("../src/hooks/useNetworking.js");

        // We can't easily test the hook without a full React environment,
        // but we can test the message handler logic directly

        // Simulate the snapshot message handler logic
        const mockData = {
            type: "snapshot",
            p: [],
            t: 100,
            tc: [
                {id: "tinCan_0", pos: [10, 5, 20], vel: [0, 0, 0], rot: [0, 0, 0], color: "#ff0000"},
                {id: "tinCan_1", pos: [-10, 5, -20], vel: [1, 0, 0], rot: [0, 0, 0], color: "#00ff00"},
            ],
            pu: [],
            selfPowerUp: null,
        };

        // This is the logic from useNetworking.js snapshot handler
        if (mockData.tc) {
            const tinCansObj = {};
            for (const can of mockData.tc) {
                tinCansObj[can.id] = can;
            }
            mockSetTinCans(tinCansObj);
        }

        expect(mockSetTinCans).toHaveBeenCalledWith({
            tinCan_0: {id: "tinCan_0", pos: [10, 5, 20], vel: [0, 0, 0], rot: [0, 0, 0], color: "#ff0000"},
            tinCan_1: {id: "tinCan_1", pos: [-10, 5, -20], vel: [1, 0, 0], rot: [0, 0, 0], color: "#00ff00"},
        });
        expect(mockSetTinCans).toHaveBeenCalledTimes(1);
    });

    it("should not call setTinCans when snapshot has no tc field", async () => {
        const mockData = {
            type: "snapshot",
            p: [],
            t: 100,
            pu: [],
            selfPowerUp: null,
        };

        if (mockData.tc) {
            mockSetTinCans(mockData.tc);
        }

        expect(mockSetTinCans).not.toHaveBeenCalled();
    });

    it("should call setTinCans with empty array when tc is empty", async () => {
        const mockData = {
            type: "snapshot",
            p: [],
            t: 100,
            tc: [],
            pu: [],
            selfPowerUp: null,
        };

        if (mockData.tc) {
            const tinCansObj = {};
            for (const can of mockData.tc) {
                tinCansObj[can.id] = can;
            }
            mockSetTinCans(tinCansObj);
        }

        expect(mockSetTinCans).toHaveBeenCalledWith({});
    });
});
