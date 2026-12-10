/**
 * Profanity Filter Utility
 * Simple client-side profanity filter for usernames
 * Uses a basic word list - in production this should be more comprehensive
 */

// Common profanity words (lowercase for case-insensitive matching)
const PROFANITY_LIST = [
    // Common English profanity
    "fuck",
    "shit",
    "damn",
    "hell",
    "ass",
    "bitch",
    "bastard",
    "cunt",
    "dick",
    "pussy",
    "cock",
    "cum",
    "jizz",
    "whore",
    "slut",
    "fag",
    "nigger",
    "nigga",
    "retard",
    "spic",
    "chink",
    "gook",
    "kike",
    "wetback",
    "towelhead",
    "raghead",
    "sandnigger",
    "coon",
    "porchmonkey",
    "jigaboo",
    "spearchucker",
    "mooncricket",
    "porchmonkey",
    "yardape",
    // Sexual content
    "penis",
    "vagina",
    "anal",
    "oral",
    "blowjob",
    "handjob",
    "rimjob",
    "fisting",
    "bukkake",
    "creampie",
    "gangbang",
    "orgy",
    "threesome",
    "masturbate",
    "masturbation",
    // Drug references
    "heroin",
    "cocaine",
    "meth",
    "crack",
    "weed",
    "marijuana",
    "lsd",
    "acid",
    "ecstasy",
    "molly",
    "xanax",
    "oxycontin",
    "percocet",
    "adderall",
    "ritalin",
    // Violence/threats
    "kill",
    "murder",
    "suicide",
    "rape",
    "molest",
    "pedophile",
    "pedo",
    "terrorist",
    "bomb",
    "shoot",
    "stab",
    "strangle",
    "hang",
    "lynch",
    // Common variations with numbers/symbols
    "fuk",
    "sh1t",
    "d1ck",
    "puss",
    "c0ck",
    "b1tch",
    "wh0re",
    "slvt",
    "f4g",
    "n1gger",
    "n1gga",
    "r3tard",
    "sp1c",
    "ch1nk",
    "g00k",
    "k1ke",
    "w3tback",
    "t0welhead",
    "r4ghead",
    "s4ndnigger",
    "c00n",
    "p0rchmonkey",
    "j1gaboo",
    "spearchucker",
    "m0oncricket",
    "y4rd4pe",
];

// Leet speak substitutions
const LEET_MAP = {
    4: "a",
    "@": "a",
    3: "e",
    1: "i",
    "!": "i",
    0: "o",
    5: "s",
    $: "s",
    7: "t",
    "+": "t",
    9: "g",
    6: "g",
    8: "b",
    2: "z",
    "?": "s",
};

/**
 * Normalize text by replacing leet speak characters
 */
function normalizeText(text) {
    return text
    .toLowerCase()
    .split("")
    .map((char) => LEET_MAP[char] || char)
    .join("");
}

/**
 * Check if text contains profanity
 * @param {string} text - Text to check
 * @returns {boolean} - True if profanity found
 */
export function containsProfanity(text) {
    if (!text || typeof text !== "string") return false;

    const normalized = normalizeText(text);

    // Check for exact word matches (with word boundaries)
    for (const word of PROFANITY_LIST) {
        // Use word boundary regex to avoid false positives (e.g., "ass" in "class")
        const regex = new RegExp(`\\b${word}\\b`, "i");
        if (regex.test(normalized)) {
            return true;
        }
    }

    return false;
}

/**
 * Filter profanity from text, replacing with asterisks
 * @param {string} text - Text to filter
 * @returns {string} - Filtered text
 */
export function filterProfanity(text) {
    if (!text || typeof text !== "string") return text;

    let filtered = text;
    const normalized = normalizeText(text);

    for (const word of PROFANITY_LIST) {
        const regex = new RegExp(`\\b${word}\\b`, "gi");
        filtered = filtered.replace(regex, "*".repeat(word.length));
    }

    return filtered;
}

/**
 * Validate username - returns object with validation result
 * @param {string} username - Username to validate
 * @returns {object} - { valid: boolean, error: string|null, filtered: string }
 */
export function validateUsername(username) {
    if (!username || typeof username !== "string") {
        return {valid: false, error: "Username is required", filtered: ""};
    }

    const trimmed = username.trim();

    if (trimmed.length === 0) {
        return {valid: false, error: "Username cannot be empty", filtered: ""};
    }

    if (trimmed.length < 2) {
        return {valid: false, error: "Username must be at least 2 characters", filtered: ""};
    }

    if (trimmed.length > 20) {
        return {valid: false, error: "Username must be 20 characters or less", filtered: ""};
    }

    // Check for valid characters (alphanumeric, spaces, underscores, hyphens)
    if (!/^[a-zA-Z0-9_\-\s]+$/.test(trimmed)) {
        return {
            valid: false,
            error: "Username can only contain letters, numbers, spaces, underscores, and hyphens",
            filtered: "",
        };
    }

    // Check for profanity
    if (containsProfanity(trimmed)) {
        return {valid: false, error: "Username contains inappropriate language", filtered: filterProfanity(trimmed)};
    }

    return {valid: true, error: null, filtered: trimmed};
}
