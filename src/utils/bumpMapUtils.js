/**
 * Bump Map Utility for Character Skins
 *
 * Procedural, texture-based bump maps for character skins (avo, egg, hdog).
 *
 * Implementation notes:
 * - Heights are generated in JS as tileable value-noise fBm and uploaded once
 *   as a shared THREE.DataTexture per preset (cached module-wide).
 * - Materials receive the standard `bumpMap`/`bumpScale` properties, so three's
 *   built-in derivative-based bump chunk does the normal perturbation. No
 *   onBeforeCompile shader patching is needed (or wanted) for bump here.
 * - Configs are chosen by Blender/GLB material name via
 *   getBumpConfigForMaterial(), using the names actually present in the skin
 *   GLBs: egg -> "egg.shell" (only), avo -> "avo,dark"/"avo.light"/"avo.pit",
 *   hdog -> "hdog.bun" (only).
 */

import * as THREE from "three";

const DEFAULT_TEXTURE_SIZE = 256;

/**
 * Clamp a value to [min, max].
 *
 * @param {number} value - Value to clamp
 * @param {number} min - Minimum value (default 0)
 * @param {number} max - Maximum value (default 1.0)
 * @returns {number} Clamped value
 */
export function clampProcedural(value, min = 0, max = 1.0) {
    return Math.max(min, Math.min(value, max));
}

/**
 * Generate a noise-perturbed normal vector (CPU helper, kept for consumers
 * that need a perturbed normal outside a shader).
 *
 * @param {THREE.Vector3} position - Position to sample noise at
 * @param {number} time - Animation time (phase offset)
 * @param {number} scale - Detail scale (larger = finer detail)
 * @returns {THREE.Vector3} Unit perturbed normal around +Y
 */
export function generateProceduralBumpNormal(position, time = 0, scale = 1.0) {
    const p = position.clone().multiplyScalar(scale);
    const hashRaw = Math.sin(p.x * 12.9898 + p.y * 78.233 + p.z * 45.1647) * 43758.5453;
    const hash = hashRaw - Math.floor(hashRaw); // Fractional part [0, 1]

    return new THREE.Vector3(
        Math.sin(p.x * 10.0 + hash * 5.0 + time * 0.5) * 0.15,
        1.0 + Math.cos(p.y * 10.0 + hash * 3.0) * 0.15,
        Math.sin(p.z * 10.0 + hash * 7.0) * 0.15
    ).normalize();
}

/** Deterministic seeded PRNG (mulberry32). */
function createSeededRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Smoothstep interpolation weights for value noise. */
const smoothstep = (t) => t * t * (3 - 2 * t);

/**
 * Generate tileable RGBA height data (grayscale in RGB, alpha 255) from
 * value-noise fBm. Each octave uses a lattice of `period`x`period` random
 * values sampled with wraparound, so opposite texture edges match exactly
 * when the texture repeats.
 *
 * @param {object} options
 * @param {number} options.size - Texture edge length in pixels
 * @param {number} options.frequency - Base noise cells across the texture
 * @param {number} options.octaves - Number of fBm octaves
 * @param {number} options.clampMax - Height values are capped at this (0-1)
 *   after contrast is applied, keeping bright peaks from producing harsh highlights
 * @param {number} options.contrast - Contrast multiplier around mid-height
 *   (1 = unchanged, 2 = heights stretched 2x). Derivative bump responds to
 *   height *slope*, so contrast matters more than absolute range.
 * @param {number} options.seed - Deterministic seed
 * @returns {Uint8Array} RGBA pixel data, size*size*4 bytes
 */
export function generateBumpHeightData({
    size = DEFAULT_TEXTURE_SIZE,
    frequency = 8,
    octaves = 4,
    clampMax = 1.0,
    contrast = 1.0,
    seed = 1,
} = {}) {
    const random = createSeededRandom(seed);
    const data = new Uint8Array(size * size * 4);

    // Pre-generate one random lattice per octave (period doubles each octave).
    const lattices = [];
    let amplitudeSum = 0;
    for (let octave = 0; octave < octaves; octave++) {
        const period = Math.max(2, Math.round(frequency * 2 ** octave));
        const values = new Float32Array(period * period);
        for (let i = 0; i < values.length; i++) values[i] = random();
        lattices.push({period, values, amplitude: 0.5 ** octave});
        amplitudeSum += 0.5 ** octave;
    }

    const sampleLattice = ({period, values}, x, y) => {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const xf = x - xi;
        const yf = y - yi;
        const sx = smoothstep(xf);
        const sy = smoothstep(yf);
        const x0 = ((xi % period) + period) % period;
        const x1 = (x0 + 1) % period;
        const y0 = ((yi % period) + period) % period;
        const y1 = (y0 + 1) % period;
        const top = values[y0 * period + x0] * (1 - sx) + values[y0 * period + x1] * sx;
        const bottom = values[y1 * period + x0] * (1 - sx) + values[y1 * period + x1] * sx;
        return top * (1 - sy) + bottom * sy;
    };

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = x / size;
            const v = y / size;
            let height = 0;
            for (const lattice of lattices) {
                height += lattice.amplitude * sampleLattice(lattice, u * lattice.period, v * lattice.period);
            }
            height /= amplitudeSum;
            const contrasted = 0.5 + (height - 0.5) * contrast;
            const gray = Math.round(clampProcedural(contrasted, 0, clampMax) * 255);
            const offset = (y * size + x) * 4;
            data[offset] = gray;
            data[offset + 1] = gray;
            data[offset + 2] = gray;
            data[offset + 3] = 255;
        }
    }

    return data;
}

/**
 * Per-material bump configuration.
 * - `repeatX`/`repeatY`: texture tiling per axis. These are per-skin because
 *   the GLB UV atlases span very different ranges (egg.shell u-width 1.46,
 *   avo,dark u-width only 0.25, hdog 1.0) — repeat compensates so features
 *   land at a similar screen size on every skin. Avo needs repeatX >> repeatY.
 * - `frequency`: noise cells per texture tile (finer = more cells).
 * - `intensity`: assigned to `material.bumpScale`. three's bump is
 *   derivative-based (tilt ≈ bumpScale × Δheight per screen pixel), and smooth
 *   fBm heights change slowly per pixel, so character presets need values
 *   > 1 (compare Arena wood at bumpScale 1 with a sharp grain texture) to
 *   produce a visible 5–10° normal tilt.
 * - `contrast`: height stretch around mid-gray (see generateBumpHeightData).
 * - `clampMax`: caps generated height peaks after contrast.
 * - `seed`: makes each preset's pattern distinct and stable across loads.
 */
export const BumpMapPresets = {
    /** Egg shell - fine grain (~4px features on screen). UV u-span is wide (1.46). */
    eggShell: {
        repeatX: 6,
        repeatY: 6,
        frequency: 44,
        intensity: 0.5,
        contrast: 3.9,
        clampMax: 0.8,
        seed: 11,
        description: "Fine shell texture",
    },

    /** Avo skin - coarser lumps (~10px). UV u-span is only 0.25, hence repeatX 10 vs repeatY 2.5. */
    avoSkin: {
        repeatX: 10,
        repeatY: 2.5,
        frequency: 22,
        intensity: 1.0,
        contrast: 2.0,
        clampMax: 0.9,
        seed: 23,
        description: "Avocado skin texture",
    },

    /** Hdog bun - soft bread texture. Only the bun (hdog.bun) gets this. */
    hdogBun: {
        repeatX: 4,
        repeatY: 4,
        frequency: 20,
        intensity: 1.0,
        contrast: 0.9,
        clampMax: 0.92,
        seed: 37,
        description: "Hotdog bun bread texture",
    },

    /** Default - minimal bump for eyes, arms, accents (their UVs are degenerate point/line spans). */
    default: {
        repeatX: 2,
        repeatY: 2,
        frequency: 12,
        intensity: 0.8,
        contrast: 1.5,
        clampMax: 1.0,
        seed: 5,
        description: "Minimal surface detail",
    },
};

/**
 * Fingerprint of the current preset values. Bump settings are baked onto
 * materials at clone time (see applyBumpMapToMaterial), so components that
 * memoize cloned skin scenes should include this in their memo deps —
 * otherwise preset edits (e.g. dev HMR) never reach already-mounted models
 * until a skin switch or remount happens to recompute the clone.
 *
 * @returns {string} Stable string that changes iff any preset value changes
 */
export function getBumpPresetsFingerprint() {
    return JSON.stringify(BumpMapPresets);
}

// Shared procedural textures, generated once per unique config and reused by
// every material/player instance that asks for them.
const bumpTextureCache = new Map();

/**
 * Get (creating and caching on first use) the shared procedural bump texture
 * for a config.
 *
 * @param {object} config - {repeatX, repeatY, frequency, contrast, clampMax, seed};
 *   legacy `scale` is accepted as a uniform repeat + frequency derivation
 * @param {number} size - Texture edge length
 * @returns {THREE.DataTexture} Tileable grayscale height texture
 */
export function getProceduralBumpTexture(config = {}, size = DEFAULT_TEXTURE_SIZE) {
    const repeatX = config.repeatX ?? config.scale ?? 1;
    const repeatY = config.repeatY ?? config.scale ?? 1;
    const frequency = config.frequency ?? Math.max(2, Math.round(8 * repeatX));
    const contrast = config.contrast ?? 1.0;
    const clampMax = config.clampMax ?? 1.0;
    const seed = config.seed ?? 1;
    const cacheKey = `${size}|${repeatX}|${repeatY}|${frequency}|${contrast}|${clampMax}|${seed}`;
    const cached = bumpTextureCache.get(cacheKey);
    if (cached) return cached;

    const data = generateBumpHeightData({
        size,
        frequency,
        contrast,
        clampMax,
        seed,
    });
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.colorSpace = THREE.NoColorSpace;
    // DataTexture defaults to NearestFilter for both mag/min, which aliases
    // badly under minification; use proper mipmapped linear filtering.
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;

    bumpTextureCache.set(cacheKey, texture);
    return texture;
}

/**
 * Resolve a partial options object against a preset.
 * Unknown presets fall back to `default`.
 */
function resolveBumpConfig(options = {}) {
    const preset = BumpMapPresets[options.preset] || BumpMapPresets.default;
    const config = {...preset};
    for (const key of ["repeatX", "repeatY", "frequency", "intensity", "contrast", "clampMax", "seed"]) {
        if (options[key] !== undefined) config[key] = options[key];
    }
    // Legacy scalar `scale` overrides both repeat axes.
    if (options.scale !== undefined) {
        config.repeatX = options.scale;
        config.repeatY = options.scale;
    }
    return config;
}

/**
 * Apply a procedural bump map to a material.
 *
 * Sets the standard `bumpMap`/`bumpScale` properties (three's built-in bump
 * chunk handles the rest) and flags the material for recompilation, since
 * adding a bump map changes the compiled program (USE_BUMPMAP).
 *
 * @param {THREE.Material} material - Three.js material to enhance
 * @param {object} [options] - Preset name and/or field overrides
 * @param {string} [options.preset] - eggShell | avoSkin | hdogFur | default
 * @param {number} [options.scale] - Texture repeat override
 * @param {number} [options.intensity] - bumpScale override
 * @param {number} [options.clampMax] - Height cap override (0-1)
 * @param {number} [options.seed] - Pattern seed override
 * @returns {THREE.Material} The enhanced material
 */
export function applyBumpMapToMaterial(material, options = {}) {
    const config = resolveBumpConfig(options);
    material.bumpMap = getProceduralBumpTexture(config);
    material.bumpScale = config.intensity;
    material.userData.proceduralBump = {...config};
    material.needsUpdate = true;
    return material;
}

/**
 * Determine bump map configuration based on material name and skin type.
 * Names below match the materials in the skin GLBs (see file header).
 *
 * @param {string} materialName - Name of the material (from Blender/GLB)
 * @param {string} skinType - Skin type: "avo", "egg", "hdog"
 * @returns {object} Bump map configuration (a copy of the preset)
 */
export function getBumpConfigForMaterial(materialName, skinType) {
    const normalizedName = (materialName || "default").toLowerCase().trim();
    // Skin ids are lowercase ("egg"|"avo"|"hdog") by convention, but callers
    // can hand us undefined (e.g. the local player's selectedSkin is dropped
    // by zustand-persist rehydration — see useGameStore onRehydrate) or
    // legacy capitalized values ("Egg", podium props). Normalize here so a
    // missing/odd value maps to the default "egg" skin instead of silently
    // falling through to the minimal `default` preset for every material.
    const normalizedSkin = (skinType ? String(skinType) : "egg").toLowerCase().trim() || "egg";

    if (normalizedSkin === "egg") {
        // Only egg.shell gets the bump map. egg.white, egg.yoke, eyes and mouth, arms get default.
        if (normalizedName === "egg.shell") {
            return {...BumpMapPresets.eggShell};
        }
        return {...BumpMapPresets.default};
    }

    if (normalizedSkin === "avo") {
        if (normalizedName.includes("dark") || normalizedName.includes("skin") || normalizedName.includes("avocado")) {
            return {...BumpMapPresets.avoSkin};
        }
        // "avo.light" flesh, "avo.pit", arms, eyes: keep minimal.
        return {...BumpMapPresets.default};
    }

    if (normalizedSkin === "hdog") {
        // skin_hdog.glb materials: "eyes and mouth", "hdog.sausage", "hdog.bun", "arms"
        // Only hdog.bun gets the bump map (bread texture). Sausage, eyes, arms get default.
        if (normalizedName === "hdog.bun") {
            return {...BumpMapPresets.hdogBun};
        }
        return {...BumpMapPresets.default};
    }

    return {...BumpMapPresets.default};
}

/**
 * Apply bump maps to every named material in a GLTF scene, based on material
 * names and skin type. Materials are cloned first so shared/source GLTF
 * materials are never mutated.
 *
 * @param {THREE.Object3D} scene - Cloned Three.js scene
 * @param {string} skinType - Skin type: "avo", "egg", "hdog"
 * @returns {THREE.Object3D} Scene with bump maps applied to its materials
 */
export function applyBumpMapsToScene(scene, skinType) {
    scene.traverse((node) => {
        if (node.isMesh && node.material) {
            const applyToMaterial = (material) => {
                if (!material || !material.name) return material;
                const cloned = material.clone();
                return applyBumpMapToMaterial(cloned, getBumpConfigForMaterial(material.name, skinType));
            };
            node.material = Array.isArray(node.material)
                ? node.material.map(applyToMaterial)
                : applyToMaterial(node.material);
        }
    });

    return scene;
}
