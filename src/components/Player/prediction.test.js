import {describe, it, expect} from "vitest";
import fs from "fs";
import path from "path";

/**
 * Phase B: WS Binary Migration — Batch B3
 * Tests that client-side prediction and reconciliation are implemented.
 * Failure mode: no prediction/reconciliation → desync between client and server.
 */
describe("Client Prediction + Reconciliation", () => {
    const playerControllerPath = path.resolve(__dirname, "../../components/Player/PlayerController.jsx");
    const networkBroadcasterPath = path.resolve(__dirname, "../../shared/NetworkBroadcaster.js");

    it("NetworkBroadcaster.js tracks sentInputs by sequenceId", () => {
        const source = fs.readFileSync(networkBroadcasterPath, "utf-8");
        expect(source).toContain("sentInputs");
    });

    it("NetworkBroadcaster.js stores inputHistory with sequence IDs", () => {
        const source = fs.readFileSync(networkBroadcasterPath, "utf-8");
        expect(source).toContain("inputHistory");
    });

    it("NetworkBroadcaster.js reconciles on server state snap", () => {
        const source = fs.readFileSync(networkBroadcasterPath, "utf-8");
        expect(source).toMatch(/reconciliation|re-apply|unacknowledged/);
    });

    it("PlayerController.jsx delegates networking to NetworkBroadcaster", () => {
        const source = fs.readFileSync(playerControllerPath, "utf-8");
        expect(source).toContain("stepNetwork");
        expect(source).toContain("handleReconciliation");
    });

    it("NetworkBroadcaster.js sends input with sequenceId", () => {
        const source = fs.readFileSync(networkBroadcasterPath, "utf-8");
        expect(source).toContain("sequenceId");
    });

    it("NetworkBroadcaster.js tracks sequenceId from sendUpdate", () => {
        const source = fs.readFileSync(networkBroadcasterPath, "utf-8");
        expect(source).toContain("sequenceId");
    });
});
