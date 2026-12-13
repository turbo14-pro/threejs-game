import React, {useLayoutEffect, useMemo, useEffect, useRef, useState} from "react";
import * as THREE from "three";
import {useTexture} from "@react-three/drei";
import {useThree, useFrame} from "@react-three/fiber";
import {useGameStore} from "../../store/useGameStore";
import {useShallow} from "zustand/react/shallow";
import LightFollower from "./LightFollower";

export default function EnvironmentSetup() {
    const {scene, gl} = useThree();
    const texture = useTexture("skybox/skybox-kitchen.webp");
    const settings = useGameStore(useShallow((state) => state.settings));
    // Sun ref handed to LightFollower, which moves it each frame so it stays
    // 50 m above and 50 m north-east of the player.
    const sunLightRef = useRef(null);
    // Pass the STABLE rigidBodyRef straight to LightFollower (do not copy
    // .current at render time — EnvironmentSetup renders before the player's
    // <RigidBody> mounts, so a render-time copy is permanently null on cold load).
    const cabinetColor = useMemo(() => new THREE.Color("#cfc1ad"), []);

    // Shadow quality settings - camera size, map resolution, and bias per tier.
    // The light follows the player (~50 m away), so the shadow camera only needs a
    // tight frustum around the player. Tighter camera = higher texel density =
    // sharper, more visible shadows (a ±1024 m frustum at 4096² is only ~2 texels/m,
    // which reads as an invisible blur on the bright arena floor).
    const shadowConfig = useMemo(() => {
        switch (settings.shadowQuality) {
            case "None":
                return {enabled: false, size: 0, cameraSize: 0, bias: 0, normalBias: 0};
            case "Low":
                return {enabled: true, size: 1024, cameraSize: 150, bias: -0.0005, normalBias: 0.0, radius: 3};
            case "Medium":
                return {enabled: true, size: 2048, cameraSize: 150, bias: -0.0005, normalBias: 0.0, radius: 1.5};
            case "High":
                return {enabled: true, size: 4096, cameraSize: 150, bias: -0.0005, normalBias: 0.01, radius: 3};
            case "Ultra":
                return {enabled: true, size: 8192, cameraSize: 150, bias: -0.0005, normalBias: 0.01, radius: 0.6};
            default:
                return {enabled: true, size: 4096, cameraSize: 300, bias: -0.0005, normalBias: 0.02, radius: 0.25};
        }
    }, [settings.shadowQuality]);

    const shadowMapSize = shadowConfig.size;
    const shadowCameraSize = shadowConfig.cameraSize;
    const shadowBias = shadowConfig.bias;
    const shadowNormalBias = shadowConfig.normalBias;
    const shadowsEnabled = shadowConfig.enabled;
    const shadowRadius = shadowConfig.radius;

    // Configure texture for equirectangular mapping
    const [envTexture, setEnvTexture] = useState(null);
    useEffect(() => {
        if (texture) {
            texture.mapping = THREE.EquirectangularReflectionMapping;
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.generateMipmaps = true;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.ClampToEdgeWrapping;
            texture.repeat.set(2, 1);
            texture.needsUpdate = true;
        }
    }, [texture]);
    useEffect(() => {
        if (texture && texture.image) {
            const img = texture.image;
            const canvas = document.createElement("canvas");
            canvas.width = img.width * 2;
            canvas.height = img.height;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, img.width, img.height);
            ctx.drawImage(img, img.width, 0, img.width, img.height);
            const et = new THREE.CanvasTexture(canvas);
            et.mapping = THREE.EquirectangularReflectionMapping;
            et.colorSpace = THREE.SRGBColorSpace;
            et.needsUpdate = true;
            setEnvTexture(et);
        }
    }, [texture]);
    useEffect(() => {
        if (envTexture) scene.environment = envTexture;
    }, [envTexture, scene]);

    useLayoutEffect(() => {
        if (!settings.skybox) {
            scene.background = cabinetColor;
            // Re-apply fog since setting scene.background can reset it
            scene.fog = new THREE.FogExp2("#ac9173", 0.0045);
        } else {
            // Don't set background to null - let the skybox mesh show through
            scene.background = null;
            scene.fog = new THREE.FogExp2("#514b44", 0.0045);
        }
    }, [settings.skybox, scene, cabinetColor]);

    // Force all materials to recompile WITH shadow support once the light and arena
    // are mounted. On a cold load the arena floor (mounted immediately) can compile its
    // shader before the shadow-casting directional light is active, so it never samples
    // the shadow map — the character (mounted later, on PLAYING) compiles with shadows,
    // which is why "shadow on character, not floor". An HMR save recompiles every
    // material, which is why shadows appear after an edit. This reproduces that once.
    // The 500ms timeout gives the LightFollower time to stabilize the light position
    // before forcing material recompilation. We also re-run when rigidBodyRef changes
    // (player physics initialize) to ensure shadows work after player spawns.
    // Additionally, track frame count to ensure we only force recompile after the light
    // has had time to stabilize its position around the player.
    const [frame, setFrame] = useState(0);
    useFrame(() => setFrame((f) => f + 1));

    useEffect(() => {
        const id = setTimeout(() => {
            scene.traverse((object) => {
                if (object.isMesh && object.material) {
                    const materials = Array.isArray(object.material) ? object.material : [object.material];
                    materials.forEach((material) => {
                        material.needsUpdate = true;
                    });
                }
            });
            if (gl.shadowMap) gl.shadowMap.needsUpdate = true;
        }, 500);
        return () => clearTimeout(id);
    }, [scene, gl]); // Re-run when rigidBodyRef changes (player spawns in after Start Game pressed)

    return (
        <>
            <hemisphereLight args={["#a2aab7", "#1f2525", 3]} />

            {/* Single shadow-casting directional light — always mounted, castShadow toggled.
     Key forces remount when quality tier changes (recreates shadow map properly).
     LightFollower drives its position each frame (player + 50 m east/north/up), so the
     initial position mirrors that offset and the shadow camera only needs a short depth range. */}
            <directionalLight
                key={settings.shadowQuality}
                ref={sunLightRef}
                position={[0, 30, 30]}
                intensity={3.0}
                color="#fff5e0"
                castShadow={shadowsEnabled}
                shadow-mapSize-width={shadowMapSize}
                shadow-mapSize-height={shadowMapSize}
                shadow-camera-left={-shadowCameraSize}
                shadow-camera-right={shadowCameraSize}
                shadow-camera-top={shadowCameraSize}
                shadow-camera-bottom={-shadowCameraSize}
                shadow-camera-near={1}
                shadow-camera-far={400}
                shadow-bias={shadowBias}
                shadow-normalBias={shadowNormalBias}
                shadow-radius={shadowRadius}
            />
            {/* Keeps the sun rigged to the player every frame */}
            <LightFollower lightRef={sunLightRef} />

            {/* Skybox background — only visible when enabled */}
            {settings.skybox && envTexture && (
                <mesh position={[0, 150, 0]} scale={[1, 0.5, 1]}>
                    <sphereGeometry args={[900, 64, 32]} />
                    <meshBasicMaterial
                        map={envTexture}
                        side={THREE.BackSide}
                        toneMapped={false}
                        depthWrite={true}
                        fog={false}
                    />
                </mesh>
            )}
        </>
    );
}
