import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {uninstallConsoleGuard} from "./consoleGuard.js";

const STORAGE_KEY = "food-frenzy-console-guard";

async function loadBootstrap() {
    vi.resetModules();
    await import("./consoleGuardBootstrap.js");
    return window.__consoleGuard;
}

function setUrl(search) {
    window.history.replaceState({}, "", `/${search}`);
}

beforeEach(() => {
    uninstallConsoleGuard();
    localStorage.clear();
    setUrl("");
});

afterEach(() => {
    uninstallConsoleGuard();
    localStorage.clear();
    setUrl("");
    delete window.__consoleGuard;
});

describe("console guard bootstrap", () => {
    it("enables caps by default", async () => {
        const guard = await loadBootstrap();

        expect(guard.enabled).toBe(true);
    });

    it("disables caps with ?console=full", async () => {
        setUrl("?console=full");

        const guard = await loadBootstrap();

        expect(guard.enabled).toBe(false);
    });

    it("disables caps when stored mode is off", async () => {
        localStorage.setItem(STORAGE_KEY, "off");

        const guard = await loadBootstrap();

        expect(guard.enabled).toBe(false);
    });

    it("persists enabling and disabling caps", async () => {
        const guard = await loadBootstrap();

        guard.disable();
        expect(guard.enabled).toBe(false);
        expect(localStorage.getItem(STORAGE_KEY)).toBe("off");

        guard.enable();
        expect(guard.enabled).toBe(true);
        expect(localStorage.getItem(STORAGE_KEY)).toBe("on");
    });
});