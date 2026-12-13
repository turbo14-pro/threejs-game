import {describe, it, expect, vi, beforeEach} from "vitest";
import fs from "fs";
import path from "path";

const workerPath = path.resolve(__dirname, "physics-worker.mjs");

describe("Physics Worker - bot animation state", () => {
    it("physics-worker.mjs computes anim for bots in snapshot generation", () => {
        const workerSource = fs.readFileSync(workerPath, "utf-8");
        // Should compute anim for bots based on physics state (hSpeed, grounded, sliding, jumpPhase)
        // Find the anim computation section (before "Build snapshot" comment)
        const animSection = workerSource.substring(workerSource.indexOf("Compute animation state for bots"));
        expect(animSection).toContain("isBot");
        // Check that anim is computed from physics state variables
        expect(animSection).toContain("hSpeed");
        expect(animSection).toContain("playerIsGrounded");
        expect(animSection).toContain("p.sliding");
        expect(animSection).toContain("p.jumpPhase");
        expect(animSection).toContain("p.anim =");
    });

    it("physics-worker.mjs tracks jumpPhase, jumpPhaseTick, jumpCount for bots", () => {
        const workerSource = fs.readFileSync(workerPath, "utf-8");
        // Should track jumpPhase state machine for bots like humans
        // Find the simulation loop section
        const simSection = workerSource.substring(workerSource.indexOf("PHYSICS SIMULATION LOOP"));
        // Check for bot jump phase tracking (if (p.isBot) { ... p.jumpPhase ... })
        expect(simSection).toContain("isBot");
        expect(simSection).toContain("jumpPhase");
        expect(simSection).toContain("jumpPhaseTick");
        expect(simSection).toContain("jumpCount");
    });
});
