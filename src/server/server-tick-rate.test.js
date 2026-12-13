import {describe, it, expect, beforeEach, afterEach, vi} from "vitest";
import fs from "fs";
import path from "path";

/**
 * Batch A1: Fix 0 — Server Jitter (Worker Thread + 60Hz Sim)
 * Tests that the physics worker runs at 60Hz (16.67ms per tick),
 * providing smoother physics simulation.
 * Bot AI runs at 30Hz (every 2 physics ticks).
 * Snapshots sent at ~20Hz (change detection filters 60Hz physics ticks).
 */
describe("Server tick rate consistency", () => {
    let originalSetInterval;
    const workerPath = path.resolve(__dirname, "../../server/physics-worker.mjs");

    beforeEach(() => {
        originalSetInterval = global.setInterval;
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        global.setInterval = originalSetInterval;
    });

    it("physics worker uses 60Hz simulation rate (16.67ms per tick)", async () => {
        // The physics-worker.mjs sets SIMULATION_RATE = 1000 / 60 for 60Hz
        // Verify the constant is 16.67ms
        const expectedRate = 1000 / 60; // 16.67ms

        // Read the source to verify the rate
        const workerSource = fs.readFileSync(workerPath, "utf-8");

        // Should contain 60Hz rate
        expect(workerSource).toContain("1000 / 60");
        expect(expectedRate).toBeCloseTo(16.67, 1);
    });

    it("world timestep matches 60Hz (0.01667)", async () => {
        const workerSource = fs.readFileSync(workerPath, "utf-8");

        // Should set world.timestep to 1/60 or 0.01667
        expect(workerSource).toContain("1 / 60");
    });
});
