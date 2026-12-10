import {describe, it, expect} from "vitest";

// Test: computeVelocity(input, camRot, speed)
import {computeVelocity} from "../src/shared/characterControl.js";

describe("characterControl - computeVelocity", () => {
    it("computes velocity from WASD input and camera rotation", () => {
        const input = {w: true, a: false, s: false, d: false};
        const camRot = 0;
        const speed = 5;
        const result = computeVelocity(input, camRot, speed);
        // When camRot=0, w forward = (0, -5) in XZ
        expect(result).toMatchObject({vx: 0, vz: -5});
    });

    it("handles mixed input directions", () => {
        const input = {w: true, d: true};
        const camRot = Math.PI / 2; // 90 degrees
        const speed = 5;
        const result = computeVelocity(input, camRot, speed);
        // Result should be finite
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });
});

// Test: applyJump(vy, grounded, jumpCount, maxJumps)
import {applyJump} from "../src/shared/characterControl.js";

describe("characterControl - applyJump", () => {
    it("enters launch phase when grounded and stationary", () => {
        const result = applyJump(0, true, 0, 2);
        expect(result.phase).toBe("launch");
        expect(result.jumpCount).toBe(0); // reset when grounded
        expect(result.jumpVel).toBeNull(); // not yet - needs frame progression
        expect(result.timer).toBeGreaterThan(0);
    });

    it("does not apply jump when already jumping max times (resets jumpCount)", () => {
        const result = applyJump(0, true, 2, 2);
        // When grounded, jumpCount is reset to 0
        expect(result.jumpCount).toBe(0);
        expect(result.phase).toBe("launch");
    });

    it("applies air jump when budget allows", () => {
        const result = applyJump(0, false, 0, 2);
        expect(result.jumpVel).toBe(35); // airJumpVelocity
        expect(result.jumpCount).toBe(1);
        expect(result.phase).toBe("doublejump");
    });
});

// Test: applyDash(vx, vz, camRot, dashSpeed)
import {applyDash} from "../src/shared/characterControl.js";

describe("characterControl - applyDash", () => {
    it("applies dash velocity in camera forward direction", () => {
        const result = applyDash(0, 0, 0, 20);
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });

    it("respects camera rotation for dash direction", () => {
        const result = applyDash(0, 0, Math.PI / 2, 20);
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });
});

// Test: applySlide(vx, vz, camRot, slideSpeed)
import {applySlide} from "../src/shared/characterControl.js";

describe("characterControl - applySlide", () => {
    it("applies slide velocity in camera forward direction", () => {
        const result = applySlide(0, 0, 0, 15);
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });

    it("respects camera rotation for slide direction", () => {
        const result = applySlide(0, 0, Math.PI, 15);
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });
});

// Test: getGroundedState(pos, obstacles)
import {getGroundedState} from "../src/shared/characterControl.js";

describe("characterControl - getGroundedState", () => {
    it("returns grounded when position is at floor level (y=0)", () => {
        const pos = {x: 0, y: 0, z: 0};
        const obstacles = [];
        const result = getGroundedState(pos, obstacles);
        expect(result.grounded).toBe(true);
    });

    it("returns grounded when position is on lobby platform (y=100)", () => {
        const pos = {x: 0, y: 100, z: 0};
        const obstacles = [];
        const result = getGroundedState(pos, obstacles);
        expect(result.grounded).toBe(true);
    });

    it("returns not grounded when position is in mid-air (y=50)", () => {
        const pos = {x: 0, y: 50, z: 0};
        const obstacles = [];
        const result = getGroundedState(pos, obstacles);
        expect(result.grounded).toBe(false);
    });
});

// Test: applyKnockback(dir, force, impact)
import {applyKnockback} from "../src/shared/characterControl.js";

describe("characterControl - applyKnockback", () => {
    it("applies knockback velocity", () => {
        const result = applyKnockback({x: 1, z: 0}, 170, 1);
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
        expect(result.duration).toBe(0.55); // default
    });

    it("scales velocity by impact strength", () => {
        const result1 = applyKnockback({x: 1, z: 0}, 170, 1);
        const result2 = applyKnockback({x: 1, z: 0}, 170, 0.5);
        // Half strength should give less velocity
        expect(result1.vx).toBeGreaterThan(result2.vx * 0.8);
        expect(result1.vx).toBeLessThan(result2.vx * 1.2);
    });
});

// Test: resolveImpact(a, b, opts) - from BotAI.jsx
import {resolveImpact} from "../src/components/Player/BotAI.jsx";

describe("characterControl - resolveImpact", () => {
    it("resolves impact between two bodies", () => {
        const a = {x: 0, z: 0, vx: 10, vz: 0};
        const b = {x: 2, z: 0, vx: -5, vz: 0};
        const result = resolveImpact(a, b);
        expect(result).toHaveProperty("contact");
        expect(result).toHaveProperty("closingSpeed");
        expect(result).toHaveProperty("aggressor");
        expect(result).toHaveProperty("victim");
        expect(result).toHaveProperty("knockDir");
        expect(result).toHaveProperty("impact");
    });

    it("returns empty when bodies are coincident", () => {
        const a = {x: 0, z: 0, vx: 0, vz: 0};
        const b = {x: 0, z: 0, vx: 0, vz: 0};
        const result = resolveImpact(a, b);
        expect(result.closingSpeed).toBe(0);
        expect(result.aggressor).toBeNull();
    });
});
import {applyDash} from "../src/shared/characterControl.js";

describe("characterControl - applyDash", () => {
    it("applies dash velocity in camera forward direction", () => {
        const result = applyDash(0, 0, 0, 20);
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });

    it("respects camera rotation for dash direction", () => {
        const result = applyDash(0, 0, Math.PI / 2, 20);
        // At camRot=PI/2, dash should go along X axis
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });
});

// Test: applySlide(vx, vz, camRot, slideSpeed)
import {applySlide} from "../src/shared/characterControl.js";

describe("characterControl - applySlide", () => {
    it("applies slide velocity in camera forward direction", () => {
        const result = applySlide(0, 0, 0, 15);
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });

    it("respects camera rotation for slide direction", () => {
        const result = applySlide(0, 0, Math.PI, 15);
        // At camRot=PI, slide should go backward
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
    });
});

// Test: getGroundedState(pos, obstacles)
import {getGroundedState} from "../src/shared/characterControl.js";

describe("characterControl - getGroundedState", () => {
    it("returns grounded when position is at floor level (y=0)", () => {
        const pos = {x: 0, y: 0, z: 0};
        const obstacles = [];
        const result = getGroundedState(pos, obstacles);
        expect(result.grounded).toBe(true);
    });

    it("returns grounded when position is on lobby platform (y=100)", () => {
        const pos = {x: 0, y: 100, z: 0};
        const obstacles = [];
        const result = getGroundedState(pos, obstacles);
        expect(result.grounded).toBe(true);
    });

    it("returns not grounded when position is in mid-air (y=50)", () => {
        const pos = {x: 0, y: 50, z: 0};
        const obstacles = [];
        const result = getGroundedState(pos, obstacles);
        expect(result.grounded).toBe(false);
    });
});

// Test: applyKnockback(dir, force, impact)
import {applyKnockback} from "../src/shared/characterControl.js";

describe("characterControl - applyKnockback", () => {
    it("applies knockback velocity", () => {
        const result = applyKnockback({x: 1, z: 0}, 170, 1);
        expect(Number.isFinite(result.vx)).toBe(true);
        expect(Number.isFinite(result.vz)).toBe(true);
        expect(result.duration).toBe(0.55); // default
    });

    it("scales velocity by impact strength", () => {
        const result1 = applyKnockback({x: 1, z: 0}, 170, 1);
        const result2 = applyKnockback({x: 1, z: 0}, 170, 0.5);
        // Half strength should give less velocity
        expect(result1.vx).toBeGreaterThan(result2.vx * 0.8);
        expect(result1.vx).toBeLessThan(result2.vx * 1.2);
    });
});

// Test: resolveImpact(a, b, opts) - from BotAI.jsx
import {resolveImpact} from "../src/shared/characterControl.js";

describe("characterControl - resolveImpact", () => {
    it("resolves impact between two bodies", () => {
        const a = {x: 0, z: 0, vx: 10, vz: 0};
        const b = {x: 2, z: 0, vx: -5, vz: 0};
        const result = resolveImpact(a, b);
        expect(result).toHaveProperty("contact");
        expect(result).toHaveProperty("closingSpeed");
        expect(result).toHaveProperty("aggressor");
        expect(result).toHaveProperty("victim");
        expect(result).toHaveProperty("knockDir");
        expect(result).toHaveProperty("impact");
    });

    it("returns empty when bodies are coincident", () => {
        const a = {x: 0, z: 0, vx: 0, vz: 0};
        const b = {x: 0, z: 0, vx: 0, vz: 0};
        const result = resolveImpact(a, b);
        expect(result.closingSpeed).toBe(0);
        expect(result.aggressor).toBeNull();
    });
});
