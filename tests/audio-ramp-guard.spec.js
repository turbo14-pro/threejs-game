import { test, expect } from "@playwright/test";

// Regression: three's PositionalAudio.updateMatrixWorld ramps panner AudioParams
// from the current world matrix. If the camera (the ambient beds' parent) ever
// holds NaN/Infinity, the stock three method calls linearRampToValueAtTime with
// a non-finite value and throws. The SoundManager guard must skip the ramp
// instead. This reproduces that exact condition with the real camera and beds.
test("positional audio guard skips non-finite camera transform", async ({ page }) => {
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(String(error && error.message)));

    await page.goto("/");
    await page.waitForFunction(
        () => {
            const sm = window.soundManager;
            return sm && sm.camera && (sm.ambientBed || sm.ambientBedB);
        },
        null,
        { timeout: 30000 }
    );

    const result = await page.evaluate(() => {
        const sm = window.soundManager;
        const cam = sm.camera;
        const beds = [sm.ambientBed, sm.ambientBedB].filter(Boolean);
        const savedPos = cam.position.clone();
        const savedQuat = cam.quaternion.clone();
        const errors = [];

        // Corrupt the parent (camera) for the duration of one synchronous update.
        cam.position.set(NaN, 0, 0);
        cam.updateMatrixWorld(true);

        for (const bed of beds) {
            try {
                bed.updateMatrixWorld();
            } catch (error) {
                errors.push(String(error && error.message));
            }
        }

        // The AudioListener is a child of the camera too; its guard must skip.
        try {
            sm.listener?.updateMatrixWorld();
        } catch (error) {
            errors.push("listener: " + String(error && error.message));
        }

        cam.position.copy(savedPos);
        cam.quaternion.copy(savedQuat);
        cam.updateMatrixWorld(true);

        return {
            errors,
            guarded: beds.map((bed) => bed.__smGuarded === true),
            names: beds.map((bed) => bed.__smName || null),
            cameraFinite:
                Number.isFinite(cam.position.x) && Number.isFinite(cam.position.y) && Number.isFinite(cam.position.z),
        };
    });

    expect(result.names.length).toBeGreaterThan(0);
    expect(result.guarded.every(Boolean)).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.cameraFinite).toBe(true);
    expect(pageErrors.filter((message) => /linearRampToValueAtTime|non-finite/i.test(message))).toEqual([]);
});