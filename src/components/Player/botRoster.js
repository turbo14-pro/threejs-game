/**
 * Bot roster builder — extracted from BotAI.jsx so the store no longer
 * imports from a component file (bundle-barrel-imports violation).
 *
 * Pure, framework-free: builds the immutable bot roster used by the runtime
 * renderer. Each bot gets a permanently assigned skin and 7 single-linear-scale
 * personality traits that affect bot decision-making without modifying base stats.
 *
 * On server load, the server randomly selects which three bots to spawn in,
 * loading each bot profile which includes a name, skin and character traits.
 * When a bot dies, the server random selects a new bot character (name, traits,
 * skin) to spawn in a new bot.
 *
 * All bots have equal base stats (health, speed, damage). Traits only affect
 * behavioral decision-making, ensuring fair gameplay.
 *
 * The BOT_PERSONALITY_TRAITS object is the single source of truth for bot names,
 * their permanent skin assignments, and their character trait multipliers.
 */

// Difficulty presets — 0 (easy) → 1 (ruthless)
export const BOT_DIFFICULTY = {
    easy: 0.25,
    normal: 0.45,
    hard: 0.7,
    insane: 0.95,
};

// Skin options for bots
export const BOT_SKINS = ["avo", "egg", "hdog"];

/**
 * Personality trait multipliers permanently assigned to each bot name.
 * This is the single source of truth for:
 * - Bot names (keys of this object)
 * - Permanent skin assignments per name
 * - 7 single-linear-scale traits that affect bot decision-making
 *
 * Each trait is a linear scale from 0.0 to 1.0:
 *  0: aggression      — how likely to engage combat
 *  1: riskTolerance   — willingness to take risks
 *  2: evade           — focus on dodging vs. standing firm
 *  3: accuracy        — hit probability when attacking
 *  4: agility         — movement speed and direction change
 *  5: decisionSpeed   — reaction speed to new inputs
 *  6: mobilityPreference — preferred movement type
 *
 * Skin assignment is deterministic per name (based on name hash), ensuring
 * the same name always gets the same skin across server and client.
 */
export const BOT_PERSONALITY_TRAITS = {
    "Mr. Feast": {
        skin: "avo",
        aggression: 0.9,
        riskTolerance: 0.8,
        evade: 1.1,
        accuracy: 1.2,
        agility: 0.8,
        decisionSpeed: 1.0,
        mobilityPreference: 0.7,
    },
    IShowSeed: {
        skin: "egg",
        aggression: 1.1,
        riskTolerance: 0.9,
        evade: 0.9,
        accuracy: 1.1,
        agility: 1.0,
        decisionSpeed: 0.8,
        mobilityPreference: 0.8,
    },
    "Steak Paul": {
        skin: "hdog",
        aggression: 0.8,
        riskTolerance: 1.0,
        evade: 1.0,
        accuracy: 0.9,
        agility: 1.1,
        decisionSpeed: 1.0,
        mobilityPreference: 0.6,
    },
    "Lionel Cheesy": {
        skin: "avo",
        aggression: 1.0,
        riskTolerance: 0.7,
        evade: 1.2,
        accuracy: 1.0,
        agility: 0.7,
        decisionSpeed: 0.9,
        mobilityPreference: 0.9,
    },
    "Cider-Man": {
        skin: "egg",
        aggression: 0.7,
        riskTolerance: 1.1,
        evade: 1.3,
        accuracy: 0.8,
        agility: 1.0,
        decisionSpeed: 1.0,
        mobilityPreference: 0.5,
    },
    "Avacado Ronaldo": {
        skin: "hdog",
        aggression: 1.2,
        riskTolerance: 0.6,
        evade: 0.8,
        accuracy: 1.3,
        agility: 1.1,
        decisionSpeed: 1.0,
        mobilityPreference: 0.7,
    },
    "Fryin' Man": {
        skin: "avo",
        aggression: 0.9,
        riskTolerance: 0.8,
        evade: 1.1,
        accuracy: 1.0,
        agility: 0.9,
        decisionSpeed: 1.0,
        mobilityPreference: 0.8,
    },
    "Soup-erman": {
        skin: "hdog",
        aggression: 1.1,
        riskTolerance: 0.7,
        evade: 1.0,
        accuracy: 1.1,
        agility: 0.8,
        decisionSpeed: 0.9,
        mobilityPreference: 0.6,
    },
    Breadpool: {
        skin: "avo",
        aggression: 0.8,
        riskTolerance: 0.9,
        evade: 1.2,
        accuracy: 0.9,
        agility: 1.0,
        decisionSpeed: 1.0,
        mobilityPreference: 0.7,
    },
    Bob: {
        skin: "egg",
        aggression: 0.6,
        riskTolerance: 0.5,
        evade: 1.4,
        accuracy: 0.7,
        agility: 1.2,
        decisionSpeed: 0.8,
        mobilityPreference: 0.9,
    },
    "S'more": {
        skin: "hdog",
        aggression: 1.3,
        riskTolerance: 0.4,
        evade: 0.7,
        accuracy: 1.2,
        agility: 0.6,
        decisionSpeed: 1.0,
        mobilityPreference: 0.5,
    },
};

/**
 * Array of all bot names from BOT_PERSONALITY_TRAITS (keys).
 * Used by tests and other modules that need the full name pool.
 */
export const BOT_NAME_POOL = Object.keys(BOT_PERSONALITY_TRAITS);

/**
 * Returns the skin assigned to a bot by name.
 * The skin assignment is permanent per name - same name always gets same skin.
 * This uses deterministic hashing based on the name, matching the server implementation.
 * @param {string} name - Bot name
 * @returns {string} Skin key ("avo", "egg", or "hdog")
 */
export const getSkinForName = (name) => {
    // Deterministic skin assignment based on name hash
    let h = 0;
    for (let i = 0; i < name.length; i++) {
        h = (h << 5) - h + name.charCodeAt(i);
        h = h | 0; // Convert to 32bit integer
    }
    // Use last bit to choose skin index (0, 1, or 2)
    const skinIndex = Math.abs(h) % BOT_SKINS.length;
    return BOT_SKINS[skinIndex];
};

/**
 * Returns the personality trait multipliers for a bot by name.
 * The trait assignment is permanent per name - same name always gets same traits.
 * This reads from BOT_PERSONALITY_TRAITS, the single source of truth.
 * @param {string} name - Bot name
 * @returns {object} Trait multipliers with 7 traits {aggression, riskTolerance, evade, accuracy, agility, decisionSpeed, mobilityPreference}
 * @returns {object} skin - The skin key assigned to this bot
 */
export const getTraitMultipliersForName = (name) => {
    const traits = BOT_PERSONALITY_TRAITS[name];
    if (traits) return traits;
    // Fallback to first entry if name not found
    return BOT_PERSONALITY_TRAITS["Mr. Feast"];
};

/**
 * Returns the skin for a bot by name, reading from BOT_PERSONALITY_TRAITS.
 * @param {string} name - Bot name
 * @returns {string} Skin key
 */
export const getSkinForBotName = (name) => {
    const traits = BOT_PERSONALITY_TRAITS[name];
    if (traits && traits.skin) return traits.skin;
    // Fallback: deterministic assignment
    return getSkinForName(name);
};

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
    // Use names from BOT_PERSONALITY_TRAITS keys as the pool
    const names = Object.keys(BOT_PERSONALITY_TRAITS);
    return names[Math.floor(rng() * names.length) % names.length];
};

/**
 * Deterministic version of pickRandomBotNames using a seed
 * Uses BOT_PERSONALITY_TRAITS keys as the name pool
 * @param {number} count - Number of names to pick
 * @param {number} seed - Deterministic seed (default: 0x12345678 to match server)
 * @returns {string[]} Array of unique bot names
 */
export const pickRandomBotNames = (count = 0, seed = 0x12345678) => {
    const total = Math.max(0, Math.trunc(count));
    const rng = createDeterministicRng(seed);
    const names = [];
    const used = new Set();
    const availableNames = Object.keys(BOT_PERSONALITY_TRAITS);

    for (let i = 0; i < total; i++) {
        let name = randomBotName(rng);
        // If name already used, pick another from available
        let retry = 0;
        while (used.has(name) && retry < 20) {
            // Pick a different random name
            name = availableNames[Math.floor(rng() * availableNames.length) % availableNames.length];
            retry++;
        }
        if (used.has(name)) break; // All names used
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
    const availableNames = Object.keys(BOT_PERSONALITY_TRAITS);

    for (let i = 0; i < total; i++) {
        let name = availableNames[Math.floor(rng() * availableNames.length) % availableNames.length];
        while (used.has(name)) {
            name = availableNames[Math.floor(rng() * availableNames.length) % availableNames.length];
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
 * Each bot gets a permanent skin assignment and 7 personality trait multipliers
 * on linear 0.0-1.0 scales that affect bot decision-making without modifying
 * base stats. Uses BOT_PERSONALITY_TRAITS as the single source of names.
 *
 * @param {object} options
 *   - {number|string} count   how many bots to spawn (0-3)
 *   - {number} difficulty     one of BOT_DIFFICULTY
 *   - {number} baseScore      starting score for the bots
 * @returns {Array<{id, name, skin, isBot, difficultyName, difficulty, score, traitMultipliers}>}
 */
export function buildBotRoster({count = 0, difficulty = BOT_DIFFICULTY.normal, baseScore = 0, seed = 0x12345678} = {}) {
    const total = normalizeBotCount(count);
    const difficultyName = Object.keys(BOT_DIFFICULTY).find((key) => BOT_DIFFICULTY[key] === difficulty) || "normal";
    // Use deterministic seed to match server's botNameSeed (default: 0x12345678)
    const names = pickRandomBotNames(total, seed);

    return Array.from({length: total}, (_, index) => {
        const name = names[index] ?? randomBotName();
        const skin = getSkinForBotName(name);
        const traitMultipliers = getTraitMultipliersForName(name);

        return {
            id: `bot-${index}`,
            name: name,
            skin: skin,
            isBot: true,
            difficultyName,
            difficulty,
            score: baseScore,
            traitMultipliers,
        };
    });
}
