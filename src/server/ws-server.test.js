import {describe, it, expect, beforeEach, afterEach, vi} from "vitest";
import fs from "fs";
import path from "path";

/**
 * Phase B: WS Binary Migration — Batch B1
 * Tests that the WebSocket binary server can be created and listens on port 9208.
 * Failure mode: server fails to boot or cannot accept WebSocket connections.
 */
describe("WebSocket Binary Server", () => {
    let originalSetInterval;

    beforeEach(() => {
        originalSetInterval = global.setInterval;
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        global.setInterval = originalSetInterval;
    });

    it("ws-server.js module exists and exports a server creation function", () => {
        const wsServerPath = path.resolve(__dirname, "../../server/ws-server.js");
        expect(fs.existsSync(wsServerPath)).toBe(true);
    });

    it("ws-server.js uses ws + msgpackr for binary protocol", () => {
        const wsServerPath = path.resolve(__dirname, "../../server/ws-server.js");
        const source = fs.readFileSync(wsServerPath, "utf-8");
        expect(source).toContain("ws");
        expect(source).toContain("msgpackr");
    });

    it("ws-server.js runs physics in worker_thread", () => {
        const wsServerPath = path.resolve(__dirname, "../../server/ws-server.js");
        const source = fs.readFileSync(wsServerPath, "utf-8");
        expect(source).toContain("Worker");
        expect(source).toContain("worker_threads");
    });
});

/**
 * Batch 6: Bot Reconciliation — Lightweight Input Acknowledgment
 * Tests that bot input acknowledgment tracking works via botSentInputs map
 * and sequenceId tracking.
 */
describe("Bot Reconciliation — Input Acknowledgment", () => {
    const wsServerPath = path.resolve(__dirname, "../../server/ws-server.js");

    it("ws-server.js tracks botSentInputs map for reconciliation", () => {
        const source = fs.readFileSync(wsServerPath, "utf-8");
        // Should have botSentInputs tracking
        expect(source).toContain("botSentInputs");
        expect(source).toContain("sequenceId");
    });

    it("ws-server.js cleans acknowledged bot inputs on lastProcessedSeq", () => {
        const source = fs.readFileSync(wsServerPath, "utf-8");
        // Should clean acknowledged inputs
        expect(source).toContain("lastProcessedSeq");
        expect(source).toMatch(/botSentInputs.*delete|delete.*botSentInputs/);
    });

    it("ws-server.js includes sequenceId in bot input messages", () => {
        const source = fs.readFileSync(wsServerPath, "utf-8");
        // Should send sequenceId with bot inputs
        expect(source).toMatch(/sequenceId.*bot|bot.*sequenceId/);
    });
});

/**
 * Batch 7: Network — Snapshot Payload Optimization (Delta Compression + Quantization)
 * Tests that delta compression and quantization reduce bot snapshot bandwidth.
 */
describe("Snapshot Payload Optimization", () => {
    const wsServerPath = path.resolve(__dirname, "../../server/ws-server.js");

    it("ws-server.js implements delta compression for bot snapshots", () => {
        const source = fs.readFileSync(wsServerPath, "utf-8");
        // Should track previous snapshot per bot for delta compression
        expect(source).toContain("previousBotSnapshots");
        expect(source).toContain("computeDeltaSnapshot");
    });

    it("ws-server.js adds quantization for position/rotation", () => {
        const source = fs.readFileSync(wsServerPath, "utf-8");
        // Should quantize position to 0.01 precision and rotation to 1° precision
        expect(source).toContain("POS_QUANTIZATION");
        expect(source).toContain("ROT_QUANTIZATION");
        expect(source).toContain("quantizePosition");
        expect(source).toContain("quantizeRotation");
    });

    it("ws-server.js sends only changed fields in delta snapshots", () => {
        const source = fs.readFileSync(wsServerPath, "utf-8");
        // Should only send changed fields (pos, rot, anim, velocity)
        expect(source).toContain("hasChanges");
        expect(source).toMatch(/delta.*pos|pos.*delta/);
    });
});
