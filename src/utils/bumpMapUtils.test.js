import {describe, expect, it} from "vitest";
import * as THREE from "three";
import {
    BumpMapPresets,
    applyBumpMapToMaterial,
    applyBumpMapsToScene,
    clampProcedural,
    generateBumpHeightData,
    generateProceduralBumpNormal,
    getBumpConfigForMaterial,
    getBumpPresetsFingerprint,
    getProceduralBumpTexture,
} from "./bumpMapUtils.js";

describe("clampProcedural", () => {
    it("clamps below min and above max", () => {
        expect(clampProcedural(-1)).toBe(0);
        expect(clampProcedural(2)).toBe(1);
        expect(clampProcedural(0.5)).toBe(0.5);
        expect(clampProcedural(0.95, 0, 0.9)).toBe(0.9);
    });
});

describe("generateProceduralBumpNormal", () => {
    it("returns a deterministic unit vector", () => {
        const a = generateProceduralBumpNormal(new THREE.Vector3(1, 2, 3), 0, 1.5);
        const b = generateProceduralBumpNormal(new THREE.Vector3(1, 2, 3), 0, 1.5);
        expect(a.distanceTo(b)).toBe(0);
        expect(a.length()).toBeCloseTo(1, 6);
        expect(a.y).toBeGreaterThan(0);
    });
});

describe("generateBumpHeightData", () => {
    it("produces deterministic RGBA data within clampMax", () => {
        const a = generateBumpHeightData({size: 32, frequency: 4, clampMax: 0.9, seed: 7});
        const b = generateBumpHeightData({size: 32, frequency: 4, clampMax: 0.9, seed: 7});
        expect(a).toEqual(b);
        expect(a.length).toBe(32 * 32 * 4);
        for (let i = 0; i < a.length; i += 4) {
            expect(a[i]).toBe(a[i + 1]);
            expect(a[i + 1]).toBe(a[i + 2]);
            expect(a[i]).toBeLessThanOrEqual(Math.round(0.9 * 255));
            expect(a[i + 3]).toBe(255);
        }
    });

    const sdOf = (data) => {
        const h = [];
        for (let i = 0; i < data.length; i += 4) h.push(data[i]);
        const mean = h.reduce((a, b) => a + b, 0) / h.length;
        return Math.sqrt(h.reduce((a, b) => a + (b - mean) ** 2, 0) / h.length);
    };

    it("increases height contrast (stddev) with the contrast option", () => {
        const plain = generateBumpHeightData({size: 64, frequency: 8, seed: 3});
        const stretched = generateBumpHeightData({size: 64, frequency: 8, contrast: 2.5, seed: 3});
        expect(sdOf(stretched)).toBeGreaterThan(sdOf(plain) * 1.5);
    });

    it("differs across seeds and tiles (left edge continues into wrapped right edge)", () => {
        const size = 32;
        const a = generateBumpHeightData({size, frequency: 8, seed: 1});
        const b = generateBumpHeightData({size, frequency: 8, seed: 2});
        expect(a).not.toEqual(b);
        // Value-noise lattice wraps, so x=0 and the (unwrapped) x=size sample
        // coincide: neighbouring columns across the seam must stay close.
        for (let y = 0; y < size; y++) {
            const left = a[(y * size + 0) * 4];
            const right = a[(y * size + (size - 1)) * 4];
            expect(Math.abs(left - right)).toBeLessThan(64);
        }
    });
});

describe("getBumpPresetsFingerprint", () => {
    it("is stable for unchanged presets and changes when a preset value changes", () => {
        const before = getBumpPresetsFingerprint();
        expect(getBumpPresetsFingerprint()).toBe(before);
        const original = BumpMapPresets.eggShell.intensity;
        try {
            BumpMapPresets.eggShell.intensity = original + 1;
            expect(getBumpPresetsFingerprint()).not.toBe(before);
        } finally {
            BumpMapPresets.eggShell.intensity = original;
        }
        expect(getBumpPresetsFingerprint()).toBe(before);
    });
});

describe("getBumpConfigForMaterial", () => {
    it("maps real GLB material names to presets", () => {
        expect(getBumpConfigForMaterial("egg.shell", "egg").description).toBe(BumpMapPresets.eggShell.description);
        expect(getBumpConfigForMaterial("avo,dark", "avo").description).toBe(BumpMapPresets.avoSkin.description);
        expect(getBumpConfigForMaterial("hdog.bun", "hdog").description).toBe(BumpMapPresets.hdogBun.description);
    });

    it("falls back to default for eyes/arms/unknown skins", () => {
        expect(getBumpConfigForMaterial("eyes and mouth", "egg").description).toBe(BumpMapPresets.default.description);
        expect(getBumpConfigForMaterial("egg.white", "egg").description).toBe(BumpMapPresets.default.description);
        expect(getBumpConfigForMaterial("egg.yoke", "egg").description).toBe(BumpMapPresets.default.description);
        expect(getBumpConfigForMaterial("arms", "avo").description).toBe(BumpMapPresets.default.description);
        expect(getBumpConfigForMaterial("hdog.sausage", "hdog").description).toBe(BumpMapPresets.default.description);
        expect(getBumpConfigForMaterial("", "unknown").description).toBe(BumpMapPresets.default.description);
        expect(getBumpConfigForMaterial(null, undefined).description).toBe(BumpMapPresets.default.description);
    });

    it("treats missing/capitalized skinType as the canonical lowercase skin", () => {
        // Regression: local player's selectedSkin is undefined after
        // zustand-persist rehydration, which used to fall through to the
        // minimal default preset for the whole egg model on initial spawn.
        for (const skinType of [undefined, null, "", "Egg", " egg "]) {
            expect(getBumpConfigForMaterial("egg.shell", skinType).description).toBe(
                BumpMapPresets.eggShell.description
            );
        }
        expect(getBumpConfigForMaterial("avo,dark", "AVO").description).toBe(BumpMapPresets.avoSkin.description);
        expect(getBumpConfigForMaterial("hdog.bun", "HDog").description).toBe(BumpMapPresets.hdogBun.description);
    });

    it("returns copies, not shared preset objects", () => {
        const config = getBumpConfigForMaterial("egg.shell", "egg");
        config.intensity = 999;
        expect(BumpMapPresets.eggShell.intensity).not.toBe(999);
    });
});

describe("applyBumpMapToMaterial", () => {
    it("assigns a repeating DataTexture bumpMap and sane bumpScale", () => {
        const material = new THREE.MeshPhysicalMaterial();
        applyBumpMapToMaterial(material, {preset: "avoSkin"});
        expect(material.bumpMap).toBeInstanceOf(THREE.DataTexture);
        expect(material.bumpMap.wrapS).toBe(THREE.RepeatWrapping);
        expect(material.bumpMap.wrapT).toBe(THREE.RepeatWrapping);
        expect(material.bumpMap.repeat.x).toBe(BumpMapPresets.avoSkin.repeatX);
        expect(material.bumpMap.repeat.y).toBe(BumpMapPresets.avoSkin.repeatY);
        expect(material.bumpScale).toBe(BumpMapPresets.avoSkin.intensity);
        // Derivative bump on smooth fBm heights needs bumpScale around 1+
        // to register (exact value is per-preset tuning; avo currently sits at 1).
        expect(material.bumpScale).toBeGreaterThanOrEqual(1);
    });

    it("uses mipmapped linear filtering instead of DataTexture nearest defaults", () => {
        const texture = getProceduralBumpTexture(BumpMapPresets.eggShell);
        expect(texture.generateMipmaps).toBe(true);
        expect(texture.minFilter).toBe(THREE.LinearMipmapLinearFilter);
        expect(texture.magFilter).toBe(THREE.LinearFilter);
    });

    it("avo preset compensates its narrow GLB UV span with repeatX >> repeatY", () => {
        // avo,dark occupies only u-width 0.25 of the atlas (see GLB), so the
        // horizontal repeat must far exceed the vertical to keep features
        // a similar screen size on both axes.
        expect(BumpMapPresets.avoSkin.repeatX).toBeGreaterThan(BumpMapPresets.avoSkin.repeatY * 2);
    });

    it("shares cached textures per config and respects overrides", () => {
        const a = new THREE.MeshPhysicalMaterial();
        const b = new THREE.MeshPhysicalMaterial();
        applyBumpMapToMaterial(a, {...BumpMapPresets.eggShell});
        applyBumpMapToMaterial(b, {preset: "eggShell"});
        expect(a.bumpMap).toBe(b.bumpMap);

        const c = new THREE.MeshPhysicalMaterial();
        applyBumpMapToMaterial(c, {preset: "default", intensity: 0.5});
        expect(c.bumpScale).toBe(0.5);
    });

    it("falls back to default for unknown presets and does not patch onBeforeCompile", () => {
        const material = new THREE.MeshPhysicalMaterial();
        const before = material.onBeforeCompile;
        applyBumpMapToMaterial(material, {preset: "does-not-exist"});
        expect(material.bumpScale).toBe(BumpMapPresets.default.intensity);
        expect(material.onBeforeCompile).toBe(before);
        expect(getProceduralBumpTexture(BumpMapPresets.default)).toBe(material.bumpMap);
    });
});

describe("applyBumpMapsToScene", () => {
    it("clones materials, applies per-name presets, and leaves unnamed materials alone", () => {
        const shell = new THREE.MeshPhysicalMaterial({name: "egg.shell"});
        const unnamed = new THREE.MeshPhysicalMaterial();
        const group = new THREE.Group();
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(), [shell, unnamed]);
        group.add(mesh);

        applyBumpMapsToScene(group, "egg");

        expect(mesh.material[0]).not.toBe(shell);
        expect(shell.bumpMap).toBeNull();
        expect(mesh.material[0].bumpScale).toBe(BumpMapPresets.eggShell.intensity);
        expect(mesh.material[1]).toBe(unnamed);
    });
});
