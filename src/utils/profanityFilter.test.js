import {describe, it, expect} from "vitest";
import {containsProfanity, filterProfanity, validateUsername} from "./profanityFilter.js";

describe("profanityFilter", () => {
    describe("containsProfanity", () => {
        it("detects common profanity", () => {
            expect(containsProfanity("fuck")).toBe(true);
            expect(containsProfanity("shit")).toBe(true);
            expect(containsProfanity("damn")).toBe(true);
            expect(containsProfanity("ass")).toBe(true);
            expect(containsProfanity("bitch")).toBe(true);
        });

        it("detects profanity with leet speak", () => {
            expect(containsProfanity("fuk")).toBe(true);
            expect(containsProfanity("sh1t")).toBe(true);
            expect(containsProfanity("d1ck")).toBe(true);
            expect(containsProfanity("puss")).toBe(true);
            expect(containsProfanity("c0ck")).toBe(true);
            expect(containsProfanity("b1tch")).toBe(true);
            expect(containsProfanity("wh0re")).toBe(true);
            expect(containsProfanity("slvt")).toBe(true);
            expect(containsProfanity("f4g")).toBe(true);
            expect(containsProfanity("n1gger")).toBe(true);
            expect(containsProfanity("n1gga")).toBe(true);
            expect(containsProfanity("r3tard")).toBe(true);
        });

        it("detects profanity case-insensitively", () => {
            expect(containsProfanity("FUCK")).toBe(true);
            expect(containsProfanity("Fuck")).toBe(true);
            expect(containsProfanity("ShIt")).toBe(true);
        });

        it("does not false positive on similar words", () => {
            expect(containsProfanity("class")).toBe(false);
            expect(containsProfanity("pass")).toBe(false);
            expect(containsProfanity("assassin")).toBe(false);
            expect(containsProfanity("bass")).toBe(false);
            expect(containsProfanity("grass")).toBe(false);
        });

        it("returns false for clean text", () => {
            expect(containsProfanity("hello world")).toBe(false);
            expect(containsProfanity("player123")).toBe(false);
            expect(containsProfanity("cool_gamer")).toBe(false);
            expect(containsProfanity("")).toBe(false);
            expect(containsProfanity(null)).toBe(false);
            expect(containsProfanity(undefined)).toBe(false);
        });
    });

    describe("filterProfanity", () => {
        it("replaces profanity with asterisks", () => {
            expect(filterProfanity("fuck")).toBe("****");
            expect(filterProfanity("shit")).toBe("****");
            expect(filterProfanity("damn")).toBe("****");
        });

        it("preserves non-profanity text", () => {
            expect(filterProfanity("hello world")).toBe("hello world");
            expect(filterProfanity("player123")).toBe("player123");
        });

        it("handles mixed content", () => {
            expect(filterProfanity("hello fuck world")).toBe("hello **** world");
        });
    });

    describe("validateUsername", () => {
        it("accepts valid usernames", () => {
            const result = validateUsername("Player123");
            expect(result.valid).toBe(true);
            expect(result.error).toBeNull();
            expect(result.filtered).toBe("Player123");
        });

        it("accepts usernames with spaces", () => {
            const result = validateUsername("Cool Player");
            expect(result.valid).toBe(true);
            expect(result.filtered).toBe("Cool Player");
        });

        it("accepts usernames with underscores and hyphens", () => {
            const result = validateUsername("cool_player-123");
            expect(result.valid).toBe(true);
            expect(result.filtered).toBe("cool_player-123");
        });

        it("rejects empty username", () => {
            const result = validateUsername("");
            expect(result.valid).toBe(false);
            expect(result.error).toBe("Username is required");
        });

        it("rejects whitespace-only username", () => {
            const result = validateUsername("   ");
            expect(result.valid).toBe(false);
            expect(result.error).toBe("Username cannot be empty");
        });

        it("rejects username too short", () => {
            const result = validateUsername("a");
            expect(result.valid).toBe(false);
            expect(result.error).toBe("Username must be at least 2 characters");
        });

        it("rejects username too long", () => {
            const result = validateUsername("a".repeat(21));
            expect(result.valid).toBe(false);
            expect(result.error).toBe("Username must be 20 characters or less");
        });

        it("rejects invalid characters", () => {
            const result = validateUsername("player@name");
            expect(result.valid).toBe(false);
            expect(result.error).toBe("Username can only contain letters, numbers, spaces, underscores, and hyphens");
        });

        it("rejects profanity", () => {
            const result = validateUsername("fuck");
            expect(result.valid).toBe(false);
            expect(result.error).toBe("Username contains inappropriate language");
        });

        it("rejects profanity with leet speak", () => {
            const result = validateUsername("sh1t");
            expect(result.valid).toBe(false);
            expect(result.error).toBe("Username contains inappropriate language");
        });

        it("rejects profanity in mixed case", () => {
            const result = validateUsername("Fuck");
            expect(result.valid).toBe(false);
            expect(result.error).toBe("Username contains inappropriate language");
        });

        it("trims whitespace", () => {
            const result = validateUsername("  Player123  ");
            expect(result.valid).toBe(true);
            expect(result.filtered).toBe("Player123");
        });

        it("handles null/undefined", () => {
            const result = validateUsername(null);
            expect(result.valid).toBe(false);
            expect(result.error).toBe("Username is required");
        });
    });
});
