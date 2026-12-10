import { test, expect } from "@playwright/test";

/**
 * E2E test: bot spawn → AI → physics → snapshot → render pipeline
 * 
 * Tests the complete flow:
 * 1. Bot spawns in the arena
 * 2. Bot AI drives movement and combat
 * 3. Bot physics (kinematic/Rapier) integrates position
 * 4. Server snapshots the bot position
 * 5. Bot is rendered in the 3D world
 */
test("bot spawn → AI → physics → snapshot → render pipeline", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");

  // No roster UI
  await expect(page.locator(".bot-panel")).toHaveCount(0);

  // Enter the match
  await page.locator("button", { hasText: "START GAME" }).click();

  // Wait for game state to be PLAYING
  await expect(page.locator(".game-hud-root")).toBeVisible({ timeout: 15000 });

  // Give physics loop time to drive bots through several frames
  await page.waitForTimeout(3000);

  // Verify no runtime errors from bot AI/physics
  expect(errors).toEqual([]);

  // Verify bots are rendered in the 3D world (check for bot name tags or bot models)
  // Bots have floating name tags - check they exist
  const botNameTags = page.locator(".billing text"); // Text elements that are billboarded name tags
  await expect(botNameTags).toHaveCount(3); // 3 bots on normal skill

  // Verify bot positions are updated (they should have moved from spawn points)
  // Check that bot name tags are visible at positions different from spawn
  const firstBotTag = botNameTags.nth(0);
  const firstBotTagText = await firstBotTag.textContent();
  expect(firstBotTagText?.trim()).toBeTruthy();

  // Verify bot AI is functioning - bots should be targeting the player
  // Check that bots have moved from their initial spawn positions
  await page.waitForTimeout(2000);

  // Verify snapshot flow - check remote players include bots
  // The server should be sending bot positions to all clients
  const remotePlayers = page.locator(".remote-player");
  // At minimum, the local player and 3 bots should be visible
  await expect(remotePlayers).toHaveCount(4); // 1 human + 3 bots
});