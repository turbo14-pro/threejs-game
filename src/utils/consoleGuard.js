const CONSOLE_METHODS = [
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
    "groupEnd",
    "time",
    "timeEnd",
    "timeStamp",
    "profile",
    "profileEnd",
    "count",
    "countReset",
    "assert",
    "clear",
];

const HEAVY_METHODS = new Set(["table", "dir", "dirxml", "trace", "profile", "profileEnd"]);
const PASSTHROUGH_METHODS = new Set(["clear", "groupEnd", "countReset"]);

const DEFAULT_LIMITS = {
    windowMs: 10_000,
    maxTotal: 300,
    maxLongTotal: 600,
    longWindowMs: 300_000,
    maxPerMethod: 200,
    maxError: 100,
    maxHeavy: 10,
    maxArgs: 3,
    maxStringLength: 2000,
    summaryIntervalMs: 60_000,
};

const GUARD_SYMBOL = Symbol.for("food-frenzy-console-guard");

function positive(value, fallback) {
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

function normalizeLimits(limits = {}) {
    return {
        windowMs: positive(limits.windowMs, DEFAULT_LIMITS.windowMs),
        maxTotal: positive(limits.maxTotal, DEFAULT_LIMITS.maxTotal),
        maxLongTotal: positive(limits.maxLongTotal, DEFAULT_LIMITS.maxLongTotal),
        longWindowMs: positive(limits.longWindowMs, DEFAULT_LIMITS.longWindowMs),
        maxPerMethod: positive(limits.maxPerMethod, DEFAULT_LIMITS.maxPerMethod),
        maxError: positive(limits.maxError, DEFAULT_LIMITS.maxError),
        maxHeavy: positive(limits.maxHeavy, DEFAULT_LIMITS.maxHeavy),
        maxArgs: Math.max(1, Math.floor(positive(limits.maxArgs, DEFAULT_LIMITS.maxArgs))),
        maxStringLength: Math.max(1, Math.floor(positive(limits.maxStringLength, DEFAULT_LIMITS.maxStringLength))),
        summaryIntervalMs: positive(limits.summaryIntervalMs, DEFAULT_LIMITS.summaryIntervalMs),
    };
}

function sanitizeArgument(argument, maxStringLength) {
    if (typeof argument === "string") {
        if (argument.length <= maxStringLength) return argument;
        return `${argument.slice(0, maxStringLength)}... (${argument.length - maxStringLength} characters trimmed)`;
    }
    if (typeof argument === "function") {
        return `[Function ${argument.name || "anonymous"}]`;
    }
    return argument;
}

function sanitizeArguments(args, limits) {
    if (args.length <= limits.maxArgs) {
        return Array.from(args, (argument) => sanitizeArgument(argument, limits.maxStringLength));
    }

    const visible = Math.max(0, limits.maxArgs - 1);
    const result = Array.from(args.slice(0, visible), (argument) =>
        sanitizeArgument(argument, limits.maxStringLength)
    );
    result.push(`... ${args.length - visible} more argument(s) not shown`);
    return result;
}

export function createConsoleGuard(options = {}) {
    const limits = normalizeLimits(options.limits);
    const ignorePatterns = (options.ignorePatterns || []).map((pattern) =>
        pattern instanceof RegExp ? pattern : new RegExp(pattern)
    );
    const originals = new Map();
    const counters = {
        windowStart: Date.now(),
        total: 0,
        longWindowStart: Date.now(),
        longTotal: 0,
        errors: 0,
        heavy: 0,
        byMethod: new Map(),
        droppedByMethod: new Map(),
        allowed: 0,
        dropped: 0,
        lifetimeAllowed: 0,
        lifetimeDropped: 0,
    };
    let dropsSinceSummary = 0;
    let lastSummary = Date.now();
    let enabled = options.enabled !== false;
    let installed = false;

    function isIgnored(args) {
        const text = args.filter((argument) => typeof argument === "string").join(" ");
        if (!text) return false;
        return ignorePatterns.some((pattern) =>
            pattern instanceof RegExp ? pattern.test(text) : text.includes(pattern)
        );
    }

    function canLog(method) {
        const now = Date.now();
        if (now - counters.windowStart >= limits.windowMs) {
            counters.windowStart = now;
            counters.total = 0;
            counters.errors = 0;
            counters.heavy = 0;
            counters.byMethod.clear();
        }
        if (now - counters.longWindowStart >= limits.longWindowMs) {
            counters.longWindowStart = now;
            counters.longTotal = 0;
        }
        if (counters.longTotal >= limits.maxLongTotal) return false;

        if (HEAVY_METHODS.has(method)) {
            if (counters.heavy >= limits.maxHeavy) return false;
            counters.heavy += 1;
        } else if (method === "error") {
            if (counters.errors >= limits.maxError) return false;
            if ((counters.byMethod.get(method) || 0) >= limits.maxPerMethod) return false;
            counters.errors += 1;
        } else {
            if (counters.total >= limits.maxTotal) return false;
            if ((counters.byMethod.get(method) || 0) >= limits.maxPerMethod) return false;
        }

        counters.byMethod.set(method, (counters.byMethod.get(method) || 0) + 1);
        counters.longTotal += 1;
        if (!HEAVY_METHODS.has(method) && method !== "error") counters.total += 1;
        return true;
    }

    function emitSummary() {
        const summary = originals.info || originals.log || originals.debug;
        if (!summary) return;

        const methods = [...counters.droppedByMethod.entries()]
            .map(([method, count]) => `${method}=${count}`)
            .join(", ");
        summary.call(
            console,
            `[consoleGuard] Suppressed ${dropsSinceSummary} console entr${dropsSinceSummary === 1 ? "y" : "ies"} (${methods}). Use ?console=full or window.__consoleGuard.disable() to disable caps.`
        );
        dropsSinceSummary = 0;
        counters.droppedByMethod.clear();
        lastSummary = Date.now();
    }

    function maybeSummary() {
        if (dropsSinceSummary > 0 && Date.now() - lastSummary >= limits.summaryIntervalMs) {
            emitSummary();
        }
    }

    function drop(method) {
        counters.dropped += 1;
        counters.lifetimeDropped += 1;
        counters.droppedByMethod.set(method, (counters.droppedByMethod.get(method) || 0) + 1);
        dropsSinceSummary += 1;
        maybeSummary();
    }

    function makeWrapper(method) {
        return function guardedConsoleMethod(...args) {
            if (PASSTHROUGH_METHODS.has(method)) {
                const original = originals.get(method);
                return original ? original.apply(console, args) : undefined;
            }

            if (!enabled) {
                const original = originals.get(method);
                return original ? original.apply(console, args) : undefined;
            }

            if (isIgnored(args)) return undefined;

            if (!canLog(method)) {
                drop(method);
                return undefined;
            }

            const original = originals.get(method);
            if (!original) return undefined;

            counters.allowed += 1;
            counters.lifetimeAllowed += 1;
            return original.apply(console, sanitizeArguments(args, limits));
        };
    }

    function install() {
        if (installed || typeof console === "undefined") return controller;

        for (const method of CONSOLE_METHODS) {
            if (typeof console[method] !== "function" || originals.has(method)) continue;
            originals.set(method, console[method]);
            try {
                console[method] = makeWrapper(method);
            } catch {
                originals.delete(method);
            }
        }

        installed = true;
        return controller;
    }

    function uninstall() {
        for (const [method, original] of originals) {
            try {
                console[method] = original;
            } catch {}
        }
        originals.clear();
        installed = false;
        return controller;
    }

    function setEnabled(nextEnabled) {
        enabled = Boolean(nextEnabled);
        if (options.storageKey) {
            try {
                localStorage.setItem(options.storageKey, enabled ? "on" : "off");
            } catch {}
        }
        return controller;
    }

    function setLimits(partial) {
        Object.assign(limits, normalizeLimits(partial));
        counters.windowStart = Date.now();
        counters.longWindowStart = Date.now();
        counters.total = 0;
        counters.longTotal = 0;
        counters.errors = 0;
        counters.heavy = 0;
        counters.byMethod.clear();
        return controller;
    }

    function stats() {
        return {
            enabled,
            installed,
            limits: { ...limits },
            window: {
                startedAt: counters.windowStart,
                elapsedMs: Date.now() - counters.windowStart,
                allowed: counters.allowed,
                dropped: counters.dropped,
                byMethod: Object.fromEntries(counters.byMethod),
                droppedByMethod: Object.fromEntries(counters.droppedByMethod),
            },
            longWindow: {
                startedAt: counters.longWindowStart,
                elapsedMs: Date.now() - counters.longWindowStart,
                total: counters.longTotal,
            },
            lifetime: {
                allowed: counters.lifetimeAllowed,
                dropped: counters.lifetimeDropped,
            },
        };
    }

    function reset() {
        counters.windowStart = Date.now();
        counters.longWindowStart = Date.now();
        counters.total = 0;
        counters.longTotal = 0;
        counters.errors = 0;
        counters.heavy = 0;
        counters.byMethod.clear();
        counters.droppedByMethod.clear();
        counters.allowed = 0;
        counters.dropped = 0;
        counters.lifetimeAllowed = 0;
        counters.lifetimeDropped = 0;
        dropsSinceSummary = 0;
        lastSummary = Date.now();
        return controller;
    }

    const controller = {
        install,
        uninstall,
        setEnabled,
        enable: () => setEnabled(true),
        disable: () => setEnabled(false),
        setLimits,
        stats,
        reset,
        get installed() {
            return installed;
        },
        get enabled() {
            return enabled;
        },
    };

    return controller;
}

export function installConsoleGuard(options = {}) {
    const existing = globalThis[GUARD_SYMBOL];
    if (existing) return existing;

    const controller = createConsoleGuard(options);
    controller.install();
    globalThis[GUARD_SYMBOL] = controller;
    return controller;
}

export function uninstallConsoleGuard() {
    const controller = globalThis[GUARD_SYMBOL];
    if (!controller) return;
    controller.uninstall();
    delete globalThis[GUARD_SYMBOL];
}

export function getConsoleGuard() {
    return globalThis[GUARD_SYMBOL] || null;
}