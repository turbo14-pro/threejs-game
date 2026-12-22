import { test, expect } from "@playwright/test";
import sharp from "sharp";

test.setTimeout(60000);

test("starting the game keeps a finite camera and renders the arena", async ({ page }) => {
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(String(error && error.message)));

    await page.goto("/");
    await page.waitForTimeout(2000);

    await page.locator("#username").fill("TestPlayer");
    await page.waitForTimeout(300);

    const start = page.locator("button").filter({ hasText: "START GAME" });
    const count = await start.count();
    let clicked = false;
    for (let index = 0; index < count; index++) {
        const button = start.nth(index);
        if (await button.isEnabled()) {
            await button.click({ force: true });
            clicked = true;
            break;
        }
    }
    expect(clicked).toBe(true);

    await expect(page.locator(".game-hud-root")).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(3000);

    const camera = await page.evaluate(() => {
        const cam = window.soundManager?.camera;
        if (!cam) return null;
        return {
            position: cam.position.toArray(),
            quaternion: cam.quaternion.toArray(),
            matrixWorldFinite: cam.matrixWorld.elements.every(Number.isFinite),
        };
    });

    expect(camera).not.toBeNull();
    expect(camera.position.every(Number.isFinite)).toBe(true);
    expect(camera.quaternion.every(Number.isFinite)).toBe(true);
    expect(camera.matrixWorldFinite).toBe(true);

    const screenshot = await page.screenshot();
    const { data, info } = await sharp(screenshot)
        .extract({ left: 256, top: 108, width: 768, height: 503 })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    let sum = 0;
    let sumSq = 0;
    let nonBlack = 0;
    for (let index = 0; index < data.length; index += info.channels) {
        const red = data[index];
        const green = data[index + 1];
        const blue = data[index + 2];
        const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        sum += luminance;
        sumSq += luminance * luminance;
        if (luminance > 16) nonBlack++;
    }

    const pixelCount = data.length / info.channels;
    const mean = sum / pixelCount;
    const stdDev = Math.sqrt(sumSq / pixelCount - mean * mean);

    expect(mean).toBeGreaterThan(25);
    expect(stdDev).toBeGreaterThan(8);
    expect(nonBlack / pixelCount).toBeGreaterThan(0.85);
    expect(pageErrors).toEqual([]);
});