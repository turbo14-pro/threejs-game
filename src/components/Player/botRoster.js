/**
 * Bot roster builder — extracted from BotAI.jsx so the store no longer
 * imports from a component file (bundle-barrel-imports violation).
 *
 * Pure, framework-free: builds the immutable bot roster used by the runtime
 * renderer. Each bot gets a random name from the pool (unique within the batch).
 */

// Difficulty presets — 0 (easy) → 1 (ruthless)
export const BOT_DIFFICULTY = {
    easy: 0.25,
    normal: 0.45,
    hard: 0.7,
    insane: 0.95,
};

// Naming pool for the floating name tags
export const BOT_NAME_POOL = [
    "Mr. Feast",
    "IShowSeed",
    "Steak Paul",
    "Lionel Cheesy",
    "Cider-Man",
    "Avacado Ronaldo",
    "Fryin' Man",
    "Soup-erman",
    "Breadpool",
    "Bob",
    "S'more",
];

/**
 * Deterministic PRNG (mulberry32) - matches server implementation
 * Returns a function yielding [0, 1) based on seed
 */
function createDeterministicRng(seed) {
    let state = seed >>> 0;
    return function next() {
        state = (state + 0x6d2b79f5) | 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const randomBotName = (rng = Math.random) => {
    const pool = BOT_NAME_POOL;
    return pool[Math.floor(rng() * pool.length) % pool.length];
};

/**
 * Deterministic version of pickRandomBotNames using a seed
 * Matches server's generateBotNames() implementation
 * @param {number} count - Number of names to pick
 * @param {number} seed - Deterministic seed (default: 0x12345678 to match server)
 * @returns {string[]} Array of unique bot names
 */
export const pickRandomBotNames = (count = 0, seed = 0x12345678) => {
    const total = Math.max(0, Math.trunc(count));
    const rng = createDeterministicRng(seed);
    const names = [];
    const used = new Set();
    for (let i = 0; i < total; i++) {
        let name = randomBotName(rng);
        for (let retry = 0; retry < 10 && used.has(name); retry++) {
            name = randomBotName(rng);
        }
        used.add(name);
        names.push(name);
    }
    return names;
};

// Backward compatibility: if called with rng function, use old behavior
export const pickRandomBotNamesLegacy = (count = 0, rng = Math.random) => {
    const total = Math.max(0, Math.trunc(count));
    const names = [];
    const used = new Set();
    for (let i = 0; i < total; i++) {
        let name = randomBotName(rng);
        for (let retry = 0; retry < 10 && used.has(name); retry++) {
            name = randomBotName(rng);
        }
        used.add(name);
        names.push(name);
    }
    return names;
};

export const normalizeBotCount = (value) => {
    const parsed = typeof value === "number" ? value : parseInt(value, 10);
    if (!Number.isFinite(parsed)) return 0;
    return Math.max(0, Math.min(3, Math.trunc(parsed)));
};

/**
 * Builds the immutable bot roster used by the runtime renderer.
 * Each bot gets a random name from the pool (unique within the batch), so the
 * floating tags differ every match.
 *
 * @param {object} options
 *   - {number|string} count   how many bots to spawn (0-3)
 *   - {number} difficulty     one of BOT_DIFFICULTY
 *   - {number} baseScore      starting score for the bots
 * @returns {Array<{id, name, isBot, difficultyName, difficulty, score}>}
 */
export function buildBotRoster({count = 0, difficulty = BOT_DIFFICULTY.normal, baseScore = 0, seed = 0x12345678} = {}) {
    const total = normalizeBotCount(count);
    const difficultyName = Object.keys(BOT_DIFFICULTY).find((key) => BOT_DIFFICULTY[key] === difficulty) || "normal";
    // Use deterministic seed to match server's botNameSeed (default: 0x12345678)
    const names = pickRandomBotNames(total, seed);

    return Array.from({length: total}, (_, index) => ({
        id: `bot-${index}`,
        name: names[index] ?? randomBotName(),
        isBot: true,
        difficultyName,
        difficulty,
        score: baseScore,
    }));
}
