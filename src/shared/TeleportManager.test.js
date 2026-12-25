import {describe, it, expect, vi} from "vitest";

// Test: TeleportManager target computation
import {
    buildCerealPositions,
    computeTeleportTarget,
    findRandomSpawnPoint,
    isTeleportConfirmed,
    LOBBY_PLATFORM_TOP_Y,
    LOBBY_RESTART_RADIUS,
    LOBBY_RESTART_SPAWN,
    LOBBY_SPAWN,
    LOBBY_SPAWN_Y,
    MAX_TELEPORT_RETRIES,
    PLAYER_HALF_TOTAL_HEIGHT,
    PLATFORM_ZONES,
    resolveTeleportAction,
    sanitizeTeleportTarget,
    START_GAME_POSITION,
} from "../shared/TeleportManager.js";

const seeded = (seed) => {
    let s = seed;
    return () => {
        s = (s * 9301 + 49297) % 233280;
        return s / 233280;
    };
};

// Golden output for the seed-42 cereal layout. This guards spawn fairness:
// changing the cereal algorithm changes legal spawn locations.
const CEREAL_POSITIONS = [
    {x: 200.65963648834017, z: 165.16598079561044},
    {x: 238.6743827160494, z: 140.3206447187929},
    {x: 32.20353223593965, z: 114.940329218107},
    {x: 49.88906035665293, z: -231.96262002743484},
    {x: 105.55812757201649, z: 146.03155006858708},
    {x: 109.33419067215361, z: -92.80555555555554},
    {x: 125.414780521262, z: 232.76063100137173},
    {x: 256.5159465020576, z: 204.7054183813443},
    {x: -165.01663237311385, z: -189.81069958847738},
    {x: -175.11882716049382, z: -30.324417009602183},
    {x: -97.51560356652949, z: -2.7417695473251102},
    {x: -34.82938957475996, z: 121.73456790123457},
    {x: -196.89694787379972, z: 211.37482853223594},
    {x: -12.832818930041165, z: -168.16186556927298},
    {x: 196.3753429355281, z: -163.04835390946502},
    {x: -82.85270919067216, z: 136.83882030178324},
    {x: -112.24537037037035, z: -244.30281207133058},
    {x: 249.43192729766807, z: -163.75720164609052},
    {x: -100.91718106995883, z: 79.18587105624144},
    {x: -222.32630315500688, z: -227.05864197530863},
];

describe("TeleportManager - computeTeleportTarget", () => {
    it("returns a target within world bounds", () => {
        const target = computeTeleportTarget({pendingTeleportTarget: null});
        expect(target.x).toBeGreaterThanOrEqual(-290);
        expect(target.x).toBeLessThanOrEqual(290);
        expect(target.z).toBeGreaterThanOrEqual(-290);
        expect(target.z).toBeLessThanOrEqual(290);
        expect(target.y).toBe(15);
    });

    it("uses pendingTeleportTarget when provided", () => {
        const target = computeTeleportTarget({pendingTeleportTarget: {x: 10, y: 20, z: 30}});
        expect(target).toEqual({x: 10, y: 20, z: 30});
    });

    it("does not sanitize pending targets (caller sanitizes)", () => {
        const pending = {x: 1000, y: 0, z: 1000};
        expect(computeTeleportTarget({pendingTeleportTarget: pending})).toEqual(pending);
        expect(sanitizeTeleportTarget(pending)).toEqual({x: 290, y: 0, z: 290});
    });

    it("handles null params", () => {
        const target = computeTeleportTarget(null);
        expect(target.y).toBe(15);
        expect(target.x).toBeGreaterThanOrEqual(-290);
        expect(target.x).toBeLessThanOrEqual(290);
        expect(target.z).toBeGreaterThanOrEqual(-290);
        expect(target.z).toBeLessThanOrEqual(290);
    });

    it("builds deterministic cereal positions for seed 42", () => {
        expect(buildCerealPositions()).toEqual(CEREAL_POSITIONS);
        expect(buildCerealPositions()).toEqual(buildCerealPositions());
    });

    it("builds 20 valid cereal boxes", () => {
        const boxes = buildCerealPositions();
        expect(boxes).toHaveLength(20);
        for (const b of boxes) {
            // Outside the center exclusion: |x| >= 45 or z outside (-75, 30)
            expect(Math.abs(b.x) >= 45 || b.z <= -75 || b.z >= 30).toBe(true);
        }
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                expect(Math.hypot(boxes[i].x - boxes[j].x, boxes[i].z - boxes[j].z)).toBeGreaterThanOrEqual(42);
            }
        }
    });

    it("rejects platform zones and falls back after 200 attempts", () => {
        // rand = 0.5 -> tx = tz = 0, inside platform zone 1
        const alwaysZone = () => 0.5;
        expect(findRandomSpawnPoint(alwaysZone)).toEqual({x: 0, y: 15, z: 80});
    });

    it("rejects points too close to cereal boxes and falls back", () => {
        // 10m from a cereal box, outside all platform zones.
        const box = CEREAL_POSITIONS[0];
        const targetX = box.x + 10;
        const targetZ = box.z;
        const toRand = (v) => v / 560 + 0.5;
        let step = 0;
        const nearCereal = () => (++step % 2 === 1 ? toRand(targetX) : toRand(targetZ));
        expect(findRandomSpawnPoint(nearCereal)).toEqual({x: 0, y: 15, z: 80});
    });

    it("avoids platform zones for many generated targets", () => {
        for (let seed = 1; seed <= 100; seed++) {
            const target = findRandomSpawnPoint(seeded(seed));
            for (const z of PLATFORM_ZONES) {
                const inZone = Math.abs(target.x - z.cx) < z.rx && Math.abs(target.z - z.cz) < z.rz;
                expect(inZone).toBe(false);
            }
        }
    });
});

describe("TeleportManager - sanitizeTeleportTarget", () => {
    it("returns null for undefined input", () => {
        expect(sanitizeTeleportTarget(undefined)).toBeNull();
    });

    it("returns null for non-finite values", () => {
        expect(sanitizeTeleportTarget({x: NaN, y: 0, z: 0})).toBeNull();
        expect(sanitizeTeleportTarget({x: 0, y: Infinity, z: 0})).toBeNull();
    });

    it("clamps values to world bounds", () => {
        const result = sanitizeTeleportTarget({x: 500, y: 100, z: 500});
        expect(result.x).toBe(290);
        expect(result.z).toBe(290);
        expect(result.y).toBe(100);
    });

    it("clamps y to valid range", () => {
        const result = sanitizeTeleportTarget({x: 0, y: -100, z: 0});
        expect(result.y).toBe(-50);
        const result2 = sanitizeTeleportTarget({x: 0, y: 500, z: 0});
        expect(result2.y).toBe(400);
    });

    it("converts numeric strings and rejects missing coordinates", () => {
        expect(sanitizeTeleportTarget({x: "10", y: "20", z: "30"})).toEqual({x: 10, y: 20, z: 30});
        expect(sanitizeTeleportTarget({x: 0, y: 0})).toBeNull();
    });
});

describe("TeleportManager - isTeleportConfirmed", () => {
    it("returns true when distance < 0.5", () => {
        expect(isTeleportConfirmed(0, 0, 0, 0.1, 0.1, 0.1)).toBe(true);
    });

    it("returns false when distance >= 0.5", () => {
        expect(isTeleportConfirmed(0, 0, 0, 1, 0, 0)).toBe(false);
    });

    it("uses a strict 0.5m boundary", () => {
        expect(isTeleportConfirmed(0, 0, 0, 0.499, 0, 0)).toBe(true);
        expect(isTeleportConfirmed(0, 0, 0, 0.5, 0, 0)).toBe(false);
    });
});

describe("TeleportManager - resolveTeleportAction", () => {
    const body = {x: 0, y: 0, z: 0};

    it("drops invalid targets without reading the body", () => {
        const getCurrent = vi.fn(() => body);
        const action = resolveTeleportAction({target: null, retries: 10, getCurrent});
        expect(action).toEqual({action: "drop", nextRetries: 0});
        expect(getCurrent).not.toHaveBeenCalled();
    });

    it("gives up after max retries", () => {
        const action = resolveTeleportAction({
            target: {x: 10, y: 0, z: 0},
            retries: MAX_TELEPORT_RETRIES,
            getCurrent: () => body,
        });
        expect(action).toEqual({action: "giveUp", nextRetries: 0});
    });

    it("allows the max-throw attempt", () => {
        const action = resolveTeleportAction({
            target: {x: 10, y: 0, z: 0},
            retries: MAX_TELEPORT_RETRIES - 1,
            getCurrent: () => body,
        });
        expect(action.action).toBe("reapply");
        expect(action.nextRetries).toBe(MAX_TELEPORT_RETRIES);
    });

    it("repairs corrupt bodies and keeps the incremented retry count", () => {
        const action = resolveTeleportAction({
            target: {x: 10, y: 0, z: 0},
            retries: 5,
            getCurrent: () => ({x: Number.NaN, y: 0, z: 0}),
        });
        expect(action.action).toBe("repair");
        expect(action.nextRetries).toBe(6);
        expect(action.target).toEqual({x: 10, y: 0, z: 0});
    });

    it("confirms when within 0.5m and resets retries", () => {
        const action = resolveTeleportAction({
            target: {x: 0.4, y: 0, z: 0},
            retries: 5,
            getCurrent: () => body,
        });
        expect(action.action).toBe("confirm");
        expect(action.nextRetries).toBe(0);
    });

    it("reapplies when far and keeps the incremented retry count", () => {
        const action = resolveTeleportAction({
            target: {x: 10, y: 0, z: 0},
            retries: 5,
            getCurrent: () => body,
        });
        expect(action.action).toBe("reapply");
        expect(action.nextRetries).toBe(6);
    });

    it("waits when no body is available", () => {
        const action = resolveTeleportAction({
            target: {x: 10, y: 0, z: 0},
            retries: 5,
            bodyAvailable: false,
            getCurrent: () => body,
        });
        expect(action.action).toBe("wait");
        expect(action.nextRetries).toBe(6);
    });
});

describe("TeleportManager - constants", () => {
    it("exports the lobby spawn position", () => {
        expect(LOBBY_SPAWN).toEqual({x: 0, y: 103.5, z: 0});
    });

    it("places the lobby restart spawn on Platform 1 within 10m of the start game position", () => {
        expect(LOBBY_PLATFORM_TOP_Y).toBe(101);
        expect(LOBBY_RESTART_SPAWN.y).toBe(LOBBY_PLATFORM_TOP_Y + PLAYER_HALF_TOTAL_HEIGHT);

        const dx = LOBBY_RESTART_SPAWN.x - START_GAME_POSITION.x;
        const dz = LOBBY_RESTART_SPAWN.z - START_GAME_POSITION.z;
        const distance = Math.hypot(dx, dz);

        expect(distance).toBeLessThanOrEqual(LOBBY_RESTART_RADIUS);
        // Outside the 4m start-button trigger so a restart cannot auto-start.
        expect(distance).toBeGreaterThan(4);

        // On Platform 1 (49 x 99 centered at the origin).
        expect(Math.abs(LOBBY_RESTART_SPAWN.x)).toBeLessThanOrEqual(24.5);
        expect(LOBBY_RESTART_SPAWN.z).toBeGreaterThanOrEqual(-49.5);
        expect(LOBBY_RESTART_SPAWN.z).toBeLessThanOrEqual(49.5);
    });

    it("keeps the lobby spawn centered on the platform at body height", () => {
        expect(LOBBY_SPAWN).toEqual({x: 0, y: LOBBY_SPAWN_Y, z: 0});
        expect(LOBBY_SPAWN_Y).toBe(103.5);
    });
});