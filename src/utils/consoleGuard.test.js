import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {createConsoleGuard} from "./consoleGuard.js";

const TRACKED_METHODS = [
    "log",
    "info",
    "warn",
    "error",
    "debug",
    "table",
    "dir",
    "dirxml",
    "trace",
    "group",
    "groupCollapsed",
    "time",
    "timeEnd",
    "profile",
    "profileEnd",
    "count",
    "assert",
];

let guard;
let originals;

beforeEach(() => {
    originals = new Map();
    for (const method of TRACKED_METHODS) {
        if (typeof console[method] !== "function") continue;
        originals.set(method, vi.spyOn(console, method).mockImplementation(() => {}));
    }

    guard = createConsoleGuard({
        enabled: true,
        ignorePatterns: [/THREE\.Clock/],
        limits: {
            windowMs: 60_000,
            maxTotal: 1000,
            maxPerMethod: 1000,
            maxError: 1000,
            maxHeavy: 1000,
            maxArgs: 3,
            maxStringLength: 50,
            summaryIntervalMs: 60_000,
        },
    });
    guard.install();
});

afterEach(() => {
    guard?.uninstall();
    guard = null;
    for (const spy of originals.values()) {
        spy.mockRestore();
    }
    originals.clear();
});

describe("consoleGuard", () => {
    it("drops logs once the per-window total is exhausted", () => {
        guard.setLimits({maxTotal: 5, maxPerMethod: 100, maxError: 100, maxHeavy: 100});

        for (let i = 0; i < 10; i++) console.log("message", i);

        expect(originals.get("log")).toHaveBeenCalledTimes(5);
        expect(guard.stats().window.dropped).toBe(5);
    });

    it("caps each console method independently", () => {
        guard.setLimits({maxTotal: 1000, maxPerMethod: 3, maxError: 100, maxHeavy: 100});

        for (let i = 0; i < 10; i++) console.warn("warn");
        console.log("ok");

        expect(originals.get("warn")).toHaveBeenCalledTimes(3);
        expect(originals.get("log")).toHaveBeenCalledTimes(1);
    });

    it("gives errors a separate budget", () => {
        guard.setLimits({maxTotal: 2, maxPerMethod: 100, maxError: 4, maxHeavy: 100});

        for (let i = 0; i < 10; i++) console.error("failure");

        expect(originals.get("error")).toHaveBeenCalledTimes(4);
    });

    it("caps heavy DevTools methods", () => {
        const heavyMethod = ["table", "dir", "dirxml", "trace"].find((method) => originals.has(method));
        expect(heavyMethod).toBeDefined();

        guard.setLimits({maxTotal: 1000, maxPerMethod: 1000, maxError: 1000, maxHeavy: 2});

        for (let i = 0; i < 6; i++) console[heavyMethod]([{value: i}]);

        expect(originals.get(heavyMethod)).toHaveBeenCalledTimes(2);
    });

    it("truncates long strings and extra arguments", () => {
        guard.setLimits({maxArgs: 2, maxStringLength: 10, maxTotal: 1000, maxPerMethod: 1000, maxError: 1000, maxHeavy: 100});

        console.log("a".repeat(100), 1, 2, 3, 4);

        const call = originals.get("log").mock.calls.at(-1);
        expect(call).toHaveLength(2);
        expect(call[0]).toBe(`${"a".repeat(10)}... (90 characters trimmed)`);
        expect(call[1]).toContain("more argument(s) not shown");
    });

    it("skips ignored messages without counting them", () => {
        guard.setLimits({maxTotal: 10, maxPerMethod: 10, maxError: 10, maxHeavy: 10});

        console.warn("THREE.Clock: deprecated");

        expect(originals.get("warn")).not.toHaveBeenCalled();
        expect(guard.stats().window.allowed).toBe(0);
    });

    it("passes everything through when disabled", () => {
        guard.disable();

        for (let i = 0; i < 20; i++) console.log("message");

        expect(originals.get("log")).toHaveBeenCalledTimes(20);
        expect(guard.stats().window.dropped).toBe(0);
    });

    it("restores the original console methods on uninstall", () => {
        const originalLog = originals.get("log");

        guard.uninstall();

        expect(console.log).toBe(originalLog);
    });

    it("caps sustained logging across the long window", () => {
        guard.setLimits({
            maxTotal: 1000,
            maxPerMethod: 1000,
            maxError: 1000,
            maxHeavy: 1000,
            longWindowMs: 60_000,
            maxLongTotal: 5,
        });

        for (let i = 0; i < 20; i++) console.log("message");

        expect(originals.get("log")).toHaveBeenCalledTimes(5);
        expect(guard.stats().longWindow.total).toBe(5);
    });

    it("resets the long window after it expires", () => {
        vi.useFakeTimers();

        try {
            guard.setLimits({
                maxTotal: 1000,
                maxPerMethod: 1000,
                maxError: 1000,
                maxHeavy: 1000,
                longWindowMs: 1000,
                maxLongTotal: 2,
            });

            console.log("a");
            console.log("b");
            console.log("c");
            expect(originals.get("log")).toHaveBeenCalledTimes(2);

            vi.advanceTimersByTime(1100);
            console.log("d");
            expect(originals.get("log")).toHaveBeenCalledTimes(3);
        } finally {
            vi.useRealTimers();
        }
    });

    it("reports per-method counters and limits", () => {
        guard.setLimits({maxTotal: 3, maxPerMethod: 3, maxError: 100, maxHeavy: 100});

        console.log("a");
        console.log("b");
        console.log("c");
        console.log("d");

        const stats = guard.stats();
        expect(stats.window.allowed).toBe(3);
        expect(stats.window.dropped).toBe(1);
        expect(stats.window.byMethod.log).toBe(3);
        expect(stats.limits.maxTotal).toBe(3);
        expect(stats.limits.maxPerMethod).toBe(3);
    });
});