/**
 * Character material enhancement: soft rim lighting.
 *
 * Patches MeshPhysicalMaterial via onBeforeCompile to add a fresnel rim term
 * to totalEmissiveRadiance. Notes for three r183:
 * - The emissive chunk is named after the map it applies
 *   (see EMISSIVE_CHUNK below). The old misspelled search string
 *   never matched, so String.replace silently left the shader
 *   unchanged and the rim never compiled.
 * - `totalEmissiveRadiance` is declared before that chunk, and `normal`
 *   (from <normal_fragment_begin>) is also already defined there, so the
 *   injection point is valid. The rim term must be added there, before
 *   lights_physical_fragment consumes the emissive term.
 * - Uniforms added via shader.uniforms still need explicit `uniform`
 *   declarations in the fragment shader.
 * - customProgramCacheKey must be set on the material BEFORE first render
 *   (three reads it while computing the program cache key, which happens
 *   before onBeforeCompile runs) — setting it inside the callback is too late.
 */

import * as THREE from "three";
import {debugLog, debugWarn} from "./debugLog.js";
import {applyBumpMapToMaterial, getBumpConfigForMaterial} from "./bumpMapUtils.js";

const RIM_CACHE_KEY = "character-rim-v3";
const EMISSIVE_CHUNK = "#include <emissivemap_fragment>";

/**
 * Add a soft fresnel rim light to a character material, preserving its base
 * colors. Mutates and returns the material.
 *
 * @param {THREE.Material} material - Material to enhance (MeshPhysicalMaterial expected)
 * @param {object} [options]
 * @param {number} [options.rimIntensity] - Rim strength (emissive multiplier)
 * @param {THREE.Color} [options.rimColor] - Rim color
 * @returns {THREE.Material} The enhanced material
 */
export function applyCharacterMaterials(material, options = {}) {
    const rimIntensity = options.rimIntensity ?? 0.05;
    const rimColor = options.rimColor ?? new THREE.Color(0.5, 0.8, 1.0); //cyan

    material.dithering = true;
    material.flatShading = false;
    material.customProgramCacheKey = () => RIM_CACHE_KEY;

    material.onBeforeCompile = (shader) => {
        shader.uniforms.rimIntensity = {value: rimIntensity};
        shader.uniforms.rimColor = {value: rimColor};

        shader.fragmentShader = `uniform float rimIntensity;\nuniform vec3 rimColor;\n${shader.fragmentShader}`;

        if (!shader.fragmentShader.includes(EMISSIVE_CHUNK)) {
            debugWarn("skin", `Rim patch skipped: ${EMISSIVE_CHUNK} not found in fragment shader`);
            return;
        }

        shader.fragmentShader = shader.fragmentShader.replace(
            EMISSIVE_CHUNK,
            `${EMISSIVE_CHUNK}
      {
        vec3 rimNormal = normalize(normal);
        vec3 viewDir = normalize(vViewPosition); // fragment -> camera (three convention)
        float rim = pow(clamp(1.0 - dot(rimNormal, viewDir), 0.0, 1.0), 2.0) * rimIntensity;
        totalEmissiveRadiance += rimColor * rim;
      }
    `
        );
    };
    return material;
}

/**
 * Apply the full character material treatment (per-material cloned, so the
 * shared GLTF source materials are never mutated) to a cloned skin scene:
 * procedural bump map by material name/skin preset, plus rim lighting.
 *
 * This is the single application path used by both live PlayerModel
 * instances (local player, bots, remote players) and the SkinPodium display
 * models in Arena, so every rendered skin looks identical.
 *
 * @param {THREE.Object3D} sceneClone - A SkeletonUtils.clone() of a skin GLB scene
 * @param {string} skinType - Skin type: "avo", "egg", "hdog"
 * @param {object} [options]
 * @param {boolean} [options.castShadow] - Mesh castShadow flag (default true)
 * @param {boolean} [options.receiveShadow] - Mesh receiveShadow flag (default true)
 * @returns {THREE.Object3D} The treated clone
 */
export function applySkinMaterialsToClone(sceneClone, skinType, options = {}) {
    const {castShadow = true, receiveShadow = true} = options;

    sceneClone.traverse((node) => {
        if (!node.isMesh) return;
        node.castShadow = castShadow;
        node.receiveShadow = receiveShadow;
        if (!node.geometry?.attributes?.normal) {
            node.geometry.computeVertexNormals();
        }

        const applyMaterial = (material) => {
            const cloned = material.clone();
            const bumpConfig = getBumpConfigForMaterial(material.name || "default", skinType);
            debugLog("skin", material.name, bumpConfig.description);
            applyBumpMapToMaterial(cloned, bumpConfig);
            return applyCharacterMaterials(cloned);
        };

        node.material = Array.isArray(node.material)
            ? node.material.map(applyMaterial)
            : applyMaterial(node.material);
    });

    return sceneClone;
}
