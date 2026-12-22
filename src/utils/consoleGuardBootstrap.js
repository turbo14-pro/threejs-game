import {installConsoleGuard} from "./consoleGuard.js";

const STORAGE_KEY = "food-frenzy-console-guard";

function readStoredMode() {
    try {
        return localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

function bootstrap() {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const mode = params.get("console");
    const stored = readStoredMode();
    const capsDisabled = mode === "full" || mode === "off" || stored === "off";

    window.__consoleGuard = installConsoleGuard({
        enabled: !capsDisabled,
        storageKey: STORAGE_KEY,
        ignorePatterns: [
            /THREE\.Clock/,
            /deprecated parameters for the initialization function/,
        ],
    });
}

bootstrap();