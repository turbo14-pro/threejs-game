import React, {useLayoutEffect, useMemo, useEffect, useRef} from "react";
import * as THREE from "three";
import {useTexture} from "@react-three/drei";
import {useThree} from "@react-three/fiber";
import {useGameStore} from "../../store/useGameStore";
import LightFollower from "./LightFollower";

export default function EnvironmentSetup({rigidBodyRef}) {
    const {scene} = useThree();
    const texture = useTexture("skybox/skybox-kitchen.webp");
    const settings = useGameStore((state) => state.settings);
    // Sun ref handed to LightFollower, which moves it each frame so it stays
    // 50 m above and 50 m north-east of the player.
    const sunLightRef = useRef(null);
    // NOTE: pass the stable rigidBodyRef straight through to LightFollower. Do NOT
    // copy rigidBodyRef.current into a local ref at render time — EnvironmentSetup
    // renders before PlayerController mounts its <RigidBody>, so a render-time copy
    // is permanently undefined on a cold load (the light then never follows the
    // player and its shadow frustum stays at the origin). LightFollower reads
    // rigidBodyRef.current live every frame instead.
    const cabinetColor = useMemo(() => new THREE.Color("#cfc1ad"), []);

    // Shadow quality settings - camera size, map resolution, and bias per tier
    // The light follows the player (~50 m away), so the shadow camera only needs
    // a tight frustum around the player. Tighter camera = higher texel density =
    // sharper, more visible shadows with less banding.
    const shadowConfig = useMemo(() => {
        switch (settings.shadowQuality) {
            case "None":
                return {enabled: false, size: 0, cameraSize: 0, bias: 0, normalBias: 0};
            case "Low":
                return {enabled: true, size: 512, cameraSize: 50, bias: -0.0005, normalBias: 0.02, radius: 1};
            case "Medium":
                return {enabled: true, size: 1024, cameraSize: 40, bias: -0.0005, normalBias: 0.02, radius: 0};
            case "High":
                return {enabled: true, size: 2048, cameraSize: 30, bias: -0.0005, normalBias: 0.02, radius: 0.25};
            case "Ultra":
                return {enabled: true, size: 4096, cameraSize: 25, bias: -0.0005, normalBias: 0.02, radius: 5};
            default:
                return {enabled: true, size: 1024, cameraSize: 40, bias: -0.0005, normalBias: 0.02};
        }
    }, [settings.shadowQuality]);

    const shadowMapSize = shadowConfig.size;
    const shadowCameraSize = shadowConfig.cameraSize;
    const shadowBias = shadowConfig.bias;
    const shadowNormalBias = shadowConfig.normalBias;
    const shadowsEnabled = shadowConfig.enabled;
    const shadowRadius = shadowConfig.radius;

    // Configure texture for equirectangular mapping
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

    return (
        <>
            <hemisphereLight args={["#f8ead4", "#414747", 1.5]} />

            {/* Single shadow-casting directional light — always mounted, castShadow toggled.
     Key forces remount when quality tier changes (recreates shadow map properly).
     LightFollower drives its position each frame (player + 50 m east/north/up). The shadow
     frustum is kept tight around the player for high texel density, but the depth range
     (near/far) is large enough to include the arena floor far below the light. */}
            <directionalLight
                key={settings.shadowQuality}
                ref={sunLightRef}
                position={[50, 50, 50]}
                intensity={3.0}
                color="#fff5e0"
                castShadow={shadowsEnabled}
                shadow-mapSize-width={shadowMapSize}
                shadow-mapSize-height={shadowMapSize}
                shadow-camera-left={-shadowCameraSize}
                shadow-camera-right={shadowCameraSize}
                shadow-camera-top={shadowCameraSize}
                shadow-camera-bottom={-shadowCameraSize}
                shadow-camera-near={0.1}
                shadow-camera-far={400}
                shadow-bias={shadowBias}
                shadow-normalBias={shadowNormalBias}
                shadow-radius={shadowRadius}
            />
            {/* Keeps the sun rigged to the player every frame */}
            <LightFollower lightRef={sunLightRef} playerBodyRef={rigidBodyRef} />

            <directionalLight
                position={[-150, 200, -300]}
                intensity={0.5}
                color="#8ab4ff" // Cool sky fill (~8000K)
            />

            {/* Skybox background — only visible when enabled */}
            {settings.skybox && texture && (
                <mesh position={[0, 150, 0]} scale={[1, 0.5, 1]}>
                    <sphereGeometry args={[900, 64, 32]} />
                    <meshBasicMaterial
                        map={texture}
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
