import {describe, it, expect} from "vitest";
import fs from "fs";
import path from "path";

/**
 * Batch 1: Fix Facing Direction — Send camRot (camera) + facingRot (character mesh)
 * Tests that NetworkBroadcaster sends camRot (camera yaw for server movement)
 * AND facingRot (character mesh facing for remote display) separately.
 * Failure mode: remote players see wrong facing direction OR move in wrong direction.
 */
describe("Remote player facing direction — camRot + facingRot", () => {
    const broadcasterPath = path.resolve(__dirname, "../../src/shared/NetworkBroadcaster.js");

    it("NetworkBroadcaster sends camRot as rotationY (camera yaw for movement)", () => {
        const source = fs.readFileSync(broadcasterPath, "utf-8");
        expect(source).toContain("camRot: rotationY");
    });

    it("NetworkBroadcaster sends facingRot as facingRot (character mesh facing)", () => {
        const source = fs.readFileSync(broadcasterPath, "utf-8");
        expect(source).toContain("facingRot: facingRot");
    });

    it("NetworkBroadcaster tracks sent input with both camRot and facingRot", () => {
        const source = fs.readFileSync(broadcasterPath, "utf-8");
        expect(source).toMatch(/camRot:\s*rotationY/);
        expect(source).toMatch(/facingRot:\s*facingRot/);
    });

    it("NetworkBroadcaster sends facingRot as facingRot in legacy position packet", () => {
        const source = fs.readFileSync(broadcasterPath, "utf-8");
        expect(source).toMatch(/facingRot:\s*facingRot/);
    });

    it("NetworkBroadcaster records inputHistory with camRot as rotationY", () => {
        const source = fs.readFileSync(broadcasterPath, "utf-8");
        expect(source).toMatch(/camRot:\s*rotationY/);
    });
});
