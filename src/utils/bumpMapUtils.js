/**
 * Bump Map Utility for Character Skins
 *
 * Provides noise-based procedural bump maps for specific materials
 * in character skins (avo, egg, hdog).
 *
 * Features:
 * - Noise-based procedural generation (no texture files needed)
 * - Material-name-based targeting
 * - Clamped whites for consistent appearance
 * - Adjustable scale and intensity
 */

import * as THREE from "three";

/**
 * Generate a noise-based procedural normal vector for bump mapping
 * Uses a hash-like function for consistent, repeatable results
 *
 * @param {THREE.Vector3} position - World position
 * @param {number} time - Animation time (for subtle animation)
 * @param {number} scale - Detail scale (larger = finer detail)
 * @returns {THREE.Vector3} Perturbed normal vector
 */
export function generateProceduralBumpNormal(position, time = 0, scale = 1.0) {
    // Hash-based noise for consistent pattern
    const hash = (p) => {
        return sin(dot(p, vec3(12.9898, 78.233, 45.1647))) * 43758.5453;
    };

    const n = hash(position.clone().multiply(scale));
    const normalized = n - floor(n); // Get fractional part [0, 1]

    // Perturb the upward normal (0, 1, 0) with noise
    const perturbation = vec3(
        sin(position.x * 10.0 + normalized * 5.0) * 0.15,
        cos(position.y * 10.0 + normalized * 3.0) * 0.15,
        sin(position.z * 10.0 + normalized * 7.0) * 0.15
    );

    // Combine with base normal and normalize
    const baseNormal = vec3(0.0, 1.0, 0.0);
    const result = normalize(baseNormal.add(perturbation));

    return result;
}

/**
 * Clamp values to avoid extreme bright spots
 * Ensures procedural noise doesn't create unwanted highlights
 *
 * @param {number} value - Value to clamp
 * @param {number} min - Minimum value (default 0)
 * @param {number} max - Maximum value (default 1.0)
 * @returns {number} Clamped value
 */
export function clampProcedural(value, min = 0, max = 1.0) {
    return max(min(value, max), min);
}

/**
 * Options for bump map configuration per material
 */
export const BumpMapPresets = {
    /** Egg shell - subtle, fine detail with clamped whites */
    eggShell: {
        scale: 3.0,
        intensity: 8,
        clampMax: 0.95, // Keep whites from being too bright
        description: "Fine shell texture",
    },

    /** Avo skin - larger scale for avocado skin texture */
    avoSkin: {
        scale: 1.5,
        intensity: 0.12,
        clampMax: 0.9,
        description: "Avocado skin texture",
    },

    /** Default - minimal bump */
    default: {
        scale: 1.0,
        intensity: 0.05,
        clampMax: 1.0,
        description: "Minimal surface detail",
    },
};

/**
 * Apply bump map enhancement to a material's onBeforeCompile shader
 *
 * This function modifies the shader to add procedural bump mapping
 * without needing texture files - purely math-based on the GPU.
 *
 * @param {THREE.Material} material - Three.js material to enhance
 * @param {object} options - Bump map configuration
 * @param {string} options.preset - Preset name (eggShell, avoSkin, default)
 * @param {number} options.scale - Detail scale override
 * @param {number} options.intensity - Bump intensity override
 * @param {number} options.clampMax - Max value clamp (0-1)
 * @returns {THREE.Material} The enhanced material
 */
export function applyBumpMapToMaterial(material, options = {}) {
    const {preset = "default", scale, intensity, clampMax} = options;

    // Use preset if not overriding with specific values
    const config = {
        ...BumpMapPresets[preset],
        ...(scale !== undefined ? {scale} : {}),
        ...(intensity !== undefined ? {intensity} : {}),
        ...(clampMax !== undefined ? {clampMax} : {}),
    };

    // Only proceed if material has onBeforeCompile or we add it
    material.onBeforeCompile = (shader) => {
        // Add bump uniform
        shader.uniforms.uBumpScale = {value: config.scale};
        shader.uniforms.uBumpIntensity = {value: config.intensity};

        // Store config for potential later use
        shader.userBumpConfig = config;

        // Inject procedural bump code AFTER the emissive fragment
        const bumpCode = `
// *** PROCEDURAL BUMP MAP ***
// Generate bump normal using noise function
vec3 bumpNormal = normalize(normal + vec3(
    sin(position.x * 10.0 + clampProcedural(hash(position * config.scale), 0, 1) * 5.0) * config.intensity,
    cos(position.y * 10.0 + clampProcedural(hash(position * config.scale), 0, 1) * 3.0) * config.intensity,
    sin(position.z * 10.0 + clampProcedural(hash(position * config.scale), 0, 1) * 7.0) * config.intensity
));
// Use modified normal for rim lighting (blend with original)
vec3 effectiveNormal = mix(normal, bumpNormal, config.intensity);
`;

        shader.fragmentShader = shader.fragmentShader.replace(
            "#include <emissive_fragment>",
            `#include <emissivmap_fragment>
      {
        vec3 rimNormal = normalize(normal);
        vec3 viewDir = normalize(-vViewPosition);
        float rim = pow(1.0 - dot(rimNormal, viewDir), 0.0, 1.0) * rimIntensity;
        totalEmissiveRadiance += rimColor * rim;
        ${bumpCode}
      }
            `
        );

        // Ensure fresh program compilation
        material.customProgramCacheKey = () => `character-rim-v1-bump-${preset}`;
    };

    return material;
}

/**
 * Determine bump map configuration based on material name and skin type
 *
 * Maps Blender material names to appropriate bump map presets
 *
 * @param {string} materialName - Name of the material (from Blender)
 * @param {string} skinType - Skin type: "avo", "egg", "hdog"
 * @returns {object} Bump map configuration options
 */
export function getBumpConfigForMaterial(materialName, skinType) {
    // Normalize material name (lowercase, trim)
    const normalizedName = materialName.toLowerCase().trim();

    // EGG SKIN - specific material mappings
    if (skinType === "egg") {
        if (normalizedName.includes("shell") || normalizedName.includes("egg") || normalizedName.includes("white")) {
            return {...BumpMapPresets.eggShell};
        }
        return {...BumpMapPresets.default};
    }

    // AVO SKIN - specific material mappings
    if (skinType === "avo") {
        if (normalizedName.includes("dark") || normalizedName.includes("skin") || normalizedName.includes("avocado")) {
            return {...BumpMapPresets.avoSkin};
        }
        if (normalizedName.includes("light") || normalizedName.includes("flesh")) {
            return {...BumpMapPresets.default};
        }
        return {...BumpMapPresets.default};
    }

    // HDOG SKIN - default or specific
    if (skinType === "hdog") {
        if (normalizedName.includes("spots") || normalizedName.includes("fur")) {
            return {
                ...BumpMapPresets.default,
                scale: 2.0,
                intensity: 0.1,
                clampMax: 0.92,
            };
        }
        return {...BumpMapPresets.default};
    }

    // Fallback
    return {...BumpMapPresets.default};
}

/**
 * Apply bump map to all materials in a cloned GLTF scene
 * based on material names and skin type
 *
 * @param {THREE.Scene} scene - Cloned Three.js scene
 * @param {string} skinType - Skin type: "avo", "egg", "hdog"
 * @returns {THREE.Scene} Scene with bump maps applied to materials
 */
export function applyBumpMapsToScene(scene, skinType) {
    scene.traverse((node) => {
        if (node.isMesh && node.material) {
            const materials = Array.isArray(node.material) ? node.material : [node.material];

            materials.forEach((mat) => {
                if (mat.name) {
                    // Get bump config based on material name and skin type
                    const config = getBumpConfigForMaterial(mat.name, skinType);

                    // Apply the bump map enhancement
                    applyBumpMapToMaterial(mat, {
                        preset:
                            Object.keys(BumpMapPresets).find(
                                (key) => JSON.stringify(BumpMapPresets[key]) === JSON.stringify(config)
                            ) || "default",
                        scale: config.scale,
                        intensity: config.intensity,
                        clampMax: config.clampMax,
                    });
                }
            });
        }
    });

    return scene;
}
