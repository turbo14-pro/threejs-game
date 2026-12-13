import {describe, expect, it} from "vitest";
import * as THREE from "three";
import {applyCharacterMaterials, applySkinMaterialsToClone} from "./characterMaterials.js";
import {BumpMapPresets} from "./bumpMapUtils.js";

/** Run the material's onBeforeCompile against three's real physical fragment shader. */
function compileWithRealFragmentShader(material) {
    const shader = {
        uniforms: {},
        fragmentShader: THREE.ShaderLib.physical.fragmentShader,
        vertexShader: THREE.ShaderLib.physical.vertexShader,
    };
    material.onBeforeCompile(shader);
    return shader;
}

describe("applyCharacterMaterials", () => {
    it("sets the program cache key before compile (not inside onBeforeCompile)", () => {
        const material = new THREE.MeshPhysicalMaterial();
        applyCharacterMaterials(material);
        expect(material.customProgramCacheKey()).toBe("character-rim-v3");
        expect(material.dithering).toBe(true);
        expect(material.flatShading).toBe(false);
    });

    it("registers rim uniforms with sane defaults", () => {
        const material = new THREE.MeshPhysicalMaterial();
        applyCharacterMaterials(material);
        const shader = compileWithRealFragmentShader(material);
        expect(shader.uniforms.rimIntensity.value).toBeGreaterThan(0);
        expect(shader.uniforms.rimIntensity.value).toBeLessThan(2);
        expect(shader.uniforms.rimColor.value).toBeInstanceOf(THREE.Color);
    });

    it("injects declared uniforms and a rim term after the emissive chunk", () => {
        const material = new THREE.MeshPhysicalMaterial();
        applyCharacterMaterials(material);
        const shader = compileWithRealFragmentShader(material);

        expect(shader.fragmentShader).toContain("uniform float rimIntensity;");
        expect(shader.fragmentShader).toContain("uniform vec3 rimColor;");
        expect(shader.fragmentShader).toContain("totalEmissiveRadiance += rimColor * rim;");
        // Chunk retained exactly once, rim block placed after it.
        expect(shader.fragmentShader.match(/#include <emissivemap_fragment>/g)).toHaveLength(1);
        const chunkIndex = shader.fragmentShader.indexOf("#include <emissivemap_fragment>");
        const rimIndex = shader.fragmentShader.indexOf("totalEmissiveRadiance += rimColor * rim;");
        expect(rimIndex).toBeGreaterThan(chunkIndex);
    });

    it("emits only valid two-argument pow() in the rim term", () => {
        const material = new THREE.MeshPhysicalMaterial();
        applyCharacterMaterials(material);
        const shader = compileWithRealFragmentShader(material);
        const rimLine = shader.fragmentShader.split("\n").find((line) => line.includes("float rim ="));
        expect(rimLine).toBeDefined();
        // vViewPosition points fragment -> camera in three; negating it would
        // point into the screen and light the whole camera-facing side.
        const viewDirLine = shader.fragmentShader.split("\n").find((line) => line.includes("vec3 viewDir ="));
        expect(viewDirLine).toContain("normalize(vViewPosition)");
        expect(viewDirLine).not.toContain("normalize(-vViewPosition)");
        // pow(x, y) takes exactly two args; a third would be invalid GLSL.
        expect(rimLine.match(/pow\(/g)).toHaveLength(1);
        expect(rimLine).not.toMatch(/pow\([^(),]+,[^(),]+,[^()]+\)/);
        expect(rimLine).toContain("clamp(1.0 - dot(rimNormal, viewDir), 0.0, 1.0)");
    });

    it("honors rimIntensity/rimColor overrides", () => {
        const material = new THREE.MeshPhysicalMaterial();
        const color = new THREE.Color(1, 0.5, 0.25);
        applyCharacterMaterials(material, {rimIntensity: 0.9, rimColor: color});
        const shader = compileWithRealFragmentShader(material);
        expect(shader.uniforms.rimIntensity.value).toBe(0.9);
        expect(shader.uniforms.rimColor.value).toBe(color);
    });
});

describe("applySkinMaterialsToClone", () => {
    function makeSkinClone() {
        const shell = new THREE.MeshPhysicalMaterial({name: "egg.shell"});
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(), shell);
        const group = new THREE.Group();
        group.add(mesh);
        return {group, mesh, shell};
    }

    it("clones materials and applies bump + rim without mutating the source material", () => {
        const {group, mesh, shell} = makeSkinClone();
        applySkinMaterialsToClone(group, "egg", {castShadow: false, receiveShadow: true});

        expect(mesh.material).not.toBe(shell);
        expect(shell.bumpMap).toBeNull();
        expect(mesh.material.bumpMap).toBeInstanceOf(THREE.DataTexture);
        expect(mesh.material.bumpScale).toBe(BumpMapPresets.eggShell.intensity);
        expect(mesh.material.customProgramCacheKey()).toBe("character-rim-v3");
        expect(mesh.castShadow).toBe(false);
        expect(mesh.receiveShadow).toBe(true);
    });

    it("defaults to castShadow + receiveShadow (live player path)", () => {
        const {group, mesh} = makeSkinClone();
        applySkinMaterialsToClone(group, "egg");
        expect(mesh.castShadow).toBe(true);
        expect(mesh.receiveShadow).toBe(true);
    });

    it("handles material arrays", () => {
        const a = new THREE.MeshPhysicalMaterial({name: "egg.shell"});
        const b = new THREE.MeshPhysicalMaterial({name: "arms"});
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(), [a, b]);
        const group = new THREE.Group();
        group.add(mesh);

        applySkinMaterialsToClone(group, "egg");

        expect(mesh.material[0].bumpScale).toBe(BumpMapPresets.eggShell.intensity);
        expect(mesh.material[1].bumpScale).toBe(BumpMapPresets.default.intensity);
        expect(a.bumpMap).toBeNull();
        expect(b.bumpMap).toBeNull();
    });
});
