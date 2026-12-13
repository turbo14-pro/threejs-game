/**
 * Bot configuration constants — single source of truth for all bot magic numbers.
 * No magic numbers in code; import from here.
 */

// Bot AI runs at 30Hz (every 2 physics ticks at 60Hz)
export const BOT_AI_RATE_HZ = 30;

// Client interpolation buffer: target latestServerTick - INTERPOLATION_TICK_OFFSET
// 3 ticks at 60Hz = 50ms buffer for ~20Hz effective snapshot rate
export const INTERPOLATION_TICK_OFFSET = 3;

// Bot reconciliation history: how many past inputs to track per bot
export const BOT_RECONCILIATION_HISTORY = 120;

// Bot physics constants
export const BOT_FALL_Y = -50; // Y threshold for bot falling off arena

// Bot AI decision constants
export const BOT_DECISION_TICK_INTERVAL = 2; // Run bot AI every 2 physics ticks (30Hz at 60Hz physics)
