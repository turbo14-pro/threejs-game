import {describe, it, expect, afterEach} from "vitest";
import {
    startSpawnLoop,
    stopSpawnLoop,
    getActivePowerUps,
    handleCollection,
    isWithinCollectionDistance,
} from "./powerUpManager.js";

afterEach(() => {
    stopSpawnLoop();
});

describe("isWithinCollectionDistance — horizontal pickup radius", () => {
    it("accepts a collector inside the 3.5 m radius", () => {
        expect(isWithinCollectionDistance({x: 0, y: 2, z: 0}, [3, 50, 0])).toBe(true);
    });

    it("rejects a collector beyond the radius", () => {
        expect(isWithinCollectionDistance({x: 0, y: 2, z: 0}, [4, 50, 0])).toBe(false);
    });

    it("ignores vertical separation (power-ups spawn at y=50)", () => {
        expect(isWithinCollectionDistance({x: 0, y: 2, z: 0}, [0, 50, 0])).toBe(true);
    });

    it("returns false for missing inputs", () => {
        expect(isWithinCollectionDistance(null, [0, 50, 0])).toBe(false);
        expect(isWithinCollectionDistance({x: 0, z: 0}, null)).toBe(false);
    });
});

describe("startSpawnLoop — immediate spawn", () => {
    it("spawns and broadcasts one power-up before the first interval elapses", () => {
        const broadcasts = [];
        startSpawnLoop((payload) => broadcasts.push(payload));

        const active = getActivePowerUps();
        expect(active.length).toBeGreaterThanOrEqual(1);
        expect(broadcasts.some((b) => b.type === "powerUpSpawn")).toBe(true);
    });
});

describe("handleCollection — authoritative removal", () => {
    it("removes the coin, broadcasts powerUpCollected, and returns the power-up", () => {
        const broadcasts = [];
        startSpawnLoop((payload) => broadcasts.push(payload));

        const [active] = getActivePowerUps();
        expect(active).toBeTruthy();

        const collected = handleCollection(active.id, "player-1", (payload) => broadcasts.push(payload));
        expect(collected).toMatchObject({id: active.id, category: active.category, rarity: active.rarity});

        const collectedMsg = broadcasts.find((b) => b.type === "powerUpCollected");
        expect(collectedMsg).toMatchObject({powerUpId: active.id, collectorId: "player-1"});
        expect(collectedMsg.powerUp).toMatchObject({id: active.id});

        expect(getActivePowerUps().find((p) => p.id === active.id)).toBeUndefined();
    });

    it("returns null when the coin is already gone", () => {
        const collected = handleCollection(999999, "player-1", () => {});
        expect(collected).toBeNull();
    });
});
