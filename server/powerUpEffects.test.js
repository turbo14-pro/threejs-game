import {describe, it, expect} from "vitest";
import {POWERUP_DURATIONS, POWERUP_EFFECTS} from "../src/config/playerConfig.js";
import {
    resolvePowerUpExpiresAt,
    isPowerUpExpired,
    getSpeedMultiplier,
    normalizePowerUp,
} from "./powerUpEffects.js";

describe("resolvePowerUpExpiresAt — authority duration math", () => {
    it("uses the rarity duration when expiresAt is absent", () => {
        const now = 1_000_000;
        const expiresAt = resolvePowerUpExpiresAt({category: "speed", rarity: "gold"}, now);
        expect(expiresAt).toBe(now + POWERUP_DURATIONS.gold * 1000);
    });

    it("falls back to 120s for an unknown rarity", () => {
        expect(resolvePowerUpExpiresAt({category: "speed", rarity: "mythic"}, 0)).toBe(120_000);
    });

    it("keeps an existing expiresAt so the authority's value wins", () => {
        expect(resolvePowerUpExpiresAt({category: "speed", rarity: "gold", expiresAt: 42}, 999)).toBe(42);
    });

    it("returns null for no power-up", () => {
        expect(resolvePowerUpExpiresAt(null)).toBeNull();
    });
});

describe("isPowerUpExpired — worker expiry clearing", () => {
    it("is false before expiry and true at/after expiry", () => {
        const powerUp = {category: "speed", rarity: "gold", expiresAt: 1000};
        expect(isPowerUpExpired(powerUp, 999)).toBe(false);
        expect(isPowerUpExpired(powerUp, 1000)).toBe(true);
        expect(isPowerUpExpired(powerUp, 1001)).toBe(true);
    });

    it("is false for an absent or un-timed power-up", () => {
        expect(isPowerUpExpired(null, 1)).toBe(false);
        expect(isPowerUpExpired({category: "speed"}, 1)).toBe(false);
    });
});

describe("getSpeedMultiplier — worker movement effect", () => {
    it("applies the rarity multiplier for active speed power-ups", () => {
        for (const rarity of Object.keys(POWERUP_EFFECTS.speed)) {
            expect(getSpeedMultiplier({category: "speed", rarity})).toBe(
                POWERUP_EFFECTS.speed[rarity].speedMultiplier
            );
        }
    });

    it("is 1 for non-speed or absent power-ups", () => {
        expect(getSpeedMultiplier(null)).toBe(1);
        expect(getSpeedMultiplier({category: "jump", rarity: "gold"})).toBe(1);
        expect(getSpeedMultiplier({category: "speed", rarity: null})).toBe(1);
    });
});

describe("normalizePowerUp — snapshot shape", () => {
    it("returns only the serialisable fields", () => {
        expect(normalizePowerUp({category: "speed", rarity: "gold", expiresAt: 5, extra: 1})).toEqual({
            category: "speed",
            rarity: "gold",
            expiresAt: 5,
        });
    });

    it("returns null when there is no power-up", () => {
        expect(normalizePowerUp(null)).toBeNull();
    });
});
