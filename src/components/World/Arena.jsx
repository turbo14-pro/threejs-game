import React, {useMemo, useEffect, useRef} from "react";
import * as THREE from "three";
import {RigidBody, CuboidCollider} from "@react-three/rapier";
import {useFrame} from "@react-three/fiber";
import {getLocalPlayerWorldPos} from "../World/items/PowerUpCoin.jsx";
import {useGLTF, Text as TextDrei} from "@react-three/drei";

import {useGameStore} from "../../store/useGameStore";
import {useShallow} from "zustand/react/shallow";
import {debugLog} from "../../utils/debugLog.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import {applySkinMaterialsToClone} from "../../utils/characterMaterials";
import {getBumpPresetsFingerprint} from "../../utils/bumpMapUtils";
import ArenaLightRays from "./LightRays";
import {useCerealBoxAssets, CerealBoxMesh, CerealBoxPhysics} from "./Obsticles/CerealBox.jsx";
import {TinCanPhysics} from "./Obsticles/TinCan.jsx";
import {PowerUpManager} from "./items/PowerUpManager.jsx";

/**
 * Helper to calculate the Y offset needed to place a rotated box on the floor.
 */
const getAdjustmentY = (extent, rotation) => {
    const {x: halfW, y: halfH, z: halfD} = extent;

    const corners = [
        new THREE.Vector3(-halfW, -halfH, -halfD),
        new THREE.Vector3(halfW, -halfH, -halfD),
        new THREE.Vector3(-halfW, halfH, -halfD),
        new THREE.Vector3(halfW, halfH, -halfD),
        new THREE.Vector3(-halfW, -halfH, halfD),
        new THREE.Vector3(halfW, -halfH, halfD),
        new THREE.Vector3(-halfW, halfH, halfD),
        new THREE.Vector3(halfW, halfH, halfD),
    ];

    const euler = new THREE.Euler(...rotation);
    const matrix = new THREE.Matrix4().makeRotationFromEuler(euler);

    let minY = Infinity;
    corners.forEach((p) => {
        p.applyMatrix4(matrix);
        if (p.y < minY) minY = p.y;
    });

    return -minY + 0.01;
};

/**
 * SkinPodium Component
 * Displays a character model on a podium with a blue touch pad to switch skins.
 */
function SkinPodium({character, position, padOffset}) {
    const setPlayerSkin = useGameStore((state) => state.setPlayerSkin);
    const {scene} = useGLTF(`skins/skin_${character.toLowerCase()}.glb`);

    // Same unified skin treatment as live players (bump + rim, materials
    // cloned per instance) so podium models match their in-game look.
    // The preset fingerprint dep keeps podium presets live under dev HMR,
    // matching PlayerModel.
    const bumpFingerprint = getBumpPresetsFingerprint();
    const clone = useMemo(() => {
        const c = SkeletonUtils.clone(scene);
        applySkinMaterialsToClone(c, character.toLowerCase(), {castShadow: false, receiveShadow: true});
        return c;
    }, [scene, character, bumpFingerprint]);

    return (
        <group position={position}>
            {/* Podium Plate */}

            <RigidBody type="fixed" position={[0, 0, 0]}>
                <mesh position={[0, 3.5, 0]}>
                    <capsuleGeometry args={[2.35, 3, 6, 24]} />
                    <meshPhysicalMaterial
                        color="#ffffff"
                        metalness={0.1}
                        roughness={0.1}
                        transmission={0.9}
                        thickness={0.5}
                        ior={1.2}
                        attenuationColor="#f0f0f0"
                        attenuationDistance={1}
                        clearcoat={1}
                        clearcoatRoughness={0}
                        envMapIntensity={1}
                        transparent
                        opacity={1}
                    />
                </mesh>
                <mesh position={[0, 0, 0]} receiveShadow>
                    <cylinderGeometry args={[2.5, 3, 2.9, 32]} />
                    <meshStandardMaterial color="#696363" metalness={0.5} roughness={0.2} envMapIntensity={1} />
                </mesh>
            </RigidBody>

            {/* Model */}
            <primitive object={clone} position={[0, 1, 0]} rotation={[0, Math.PI, 0]} scale={[2, 2, 2]} />

            {/* Blue Touch Pad - Sitting on carpet */}
            <RigidBody
                type="fixed"
                sensor
                onIntersectionEnter={() => setPlayerSkin(character.toLowerCase())}
                position={padOffset}>
                <CuboidCollider args={[1.5, 0.1, 1.5]} />
                <mesh position={[0, 0.12, 0]} receiveShadow>
                    <boxGeometry args={[3, 0.1, 3]} />
                    <meshStandardMaterial
                        color="#0088ff"
                        emissive="#0088ff"
                        emissiveIntensity={4}
                        toneMapped={false}
                        transparent
                        opacity={0.8}
                    />
                </mesh>
            </RigidBody>
        </group>
    );
}

/**
 * Arena Component
 * Restores the original 3D level layout from the vanilla JS version
 * while applying the new procedural wood texture.
 */
export default function Arena() {
    const matchPhase = useGameStore((state) => state.game.phase);
    const setMatchPhase = useGameStore((state) => state.setMatchPhase);
    const countdown = useGameStore((state) => state.game.countdown);
    const setCountdown = useGameStore((state) => state.setCountdown);
    const triggerWorldReset = useGameStore((state) => state.triggerWorldReset);
    const timerRemaining = useGameStore((state) => state.game.timerRemaining);

    // Match Countdown Timer (client-side, overridden by server)
    useEffect(() => {
        if (matchPhase === "LOBBY") return;

        const interval = setInterval(() => {
            if (countdown > 0) {
                setCountdown(countdown - 1);
            } else {
                // Phase Transitions
                if (matchPhase === "PREMATCH") {
                    setMatchPhase("DROP");
                    setCountdown(3);
                    // Teleport to drop platforms
                    triggerWorldReset();
                } else if (matchPhase === "DROP") {
                    setMatchPhase("BATTLE");
                }
            }
        }, 1000);

        return () => clearInterval(interval);
    }, [matchPhase, countdown]);

    // Send addTinCan messages to server on mount (after match starts)
    useEffect(() => {
        const sendTinCans = () => {
            if (matchPhase !== "BATTLE") return;

            // Signal server to spawn 20 tin cans with deterministic seed 43
            // Server will handle spawning and physics authoritatively
            if (window.gameClient && window.gameClient.sendTinCanSetup) {
                window.gameClient.sendTinCanSetup(43);
            }
        };

        if (matchPhase === "BATTLE") {
            sendTinCans();
        }
    }, [matchPhase]);

    // Load Cereal Box assets cleanly using the custom hook
    const {
        geometry: cerealBoxGeometry,
        material: cerealBoxMaterial,
        texture: munchiesTexture,
        extent: cerealBoxExtent,
    } = useCerealBoxAssets();

    // Helper: generate procedural wood canvas with color and bump map
    const makeWoodCanvas = (baseColor, contrast) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 512;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = baseColor;
        ctx.fillRect(0, 0, 512, 512);

        for (let i = 0; i < 1000; i++) {
            const x = Math.random() * 512;
            const y = Math.random() * 512;
            const length = 100 + Math.random() * 150;
            const opacity = contrast + Math.random() * 0.5;
            ctx.strokeStyle = `rgba(30, 20, 20, ${opacity})`;
            ctx.lineWidth = contrast + Math.random() * 1.5;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.bezierCurveTo(
                x + (Math.random() - 5),
                y + length * 0.3,
                x + (Math.random() - 5),
                y + length * 0.6,
                x,
                y + length
            );
            ctx.stroke();
        }

        // Create color texture
        const colorTex = new THREE.CanvasTexture(canvas);
        colorTex.wrapS = colorTex.wrapT = THREE.MirroredRepeatWrapping;
        colorTex.repeat.set(30, 10);
        colorTex.format = THREE.RGBAFormat;
        colorTex.type = THREE.UnsignedByteType;
        colorTex.colorSpace = THREE.NoColorSpace; // Required for color data textures
        colorTex.needsUpdate = true;

        const bumpTex = new THREE.CanvasTexture(canvas);
        bumpTex.wrapS = colorTex.wrapT = THREE.MirroredRepeatWrapping;
        bumpTex.repeat.set(30, 10);
        bumpTex.format = THREE.RGBAFormat;
        bumpTex.type = THREE.UnsignedByteType;
        bumpTex.colorSpace = THREE.NoColorSpace; // Required for color data textures
        bumpTex.needsUpdate = true;

        return {colorTex, bumpTex};
    };

    // Extreme wood color for debugging - bright white base with dark grain
    const {colorTex: woodTexture} = useMemo(() => makeWoodCanvas("#927c66", 0), []);
    const {bumpTex: woodBumpTexture} = useMemo(() => makeWoodCanvas("#ffffff", 3), []);
    const {colorTex: darkWoodTexture, bumpTex: darkWoodBumpTexture} = useMemo(() => makeWoodCanvas("#4d4238"), []);

    // Seeded random for synced layouts
    const seededRandom = (seed) => {
        let s = seed;
        return () => {
            s = (s * 9301 + 49297) % 233280;
            return s / 233280;
        };
    };

    // Use normal map to affect how light shines off the surface
    // Add clearcoat for wood-like sheen - simulates clear protective finish
    // map={woodTexture} provides the wood grain colors
    // normalMap={woodNormalMap} affects how light shines off the surface
    const woodMaterial = (
        <meshPhysicalMaterial
            reflectivity={1}
            clearcoat={0.5}
            map={woodTexture}
            specular={0x6e3e10}
            shininess={0}
            roughness={0.5}
            envMapIntensity={1}
            metalness={0}
            bumpMap={woodBumpTexture}
            bumpScale={1}
        />
    );

    const cerealBoxes = useMemo(() => {
        const random = seededRandom(42); // SYNC SEED
        const boxes = [];

        // Possible 90-degree orthogonal orientations (upside down removed)
        const orientations = [
            [0, 0, 0], // Standing
            [Math.PI / 2, 0, 0], // On face
            [0, 0, Math.PI / 2], // On side
            [-Math.PI / 2, 0, 0], // On back face
            [0, 0, -Math.PI / 2], // On other side
        ];

        const boxColors = [
            "#ff4d4d",
            "#4dff4d",
            "#4d4dff",
            "#ffff4d",
            "#ff4dff",
            "#4dffff",
            "#ff9933",
            "#9933ff",
            "#33ff99",
            "#ff3399",
            "#3399ff",
            "#99ff33",
            "#cc0000",
            "#00cc00",
            "#0000cc",
            "#cccc00",
            "#cc00cc",
            "#00cccc",
            "#ffcc00",
            "#ff6600",
        ].map((c) => new THREE.Color(c));

        for (let i = 0; i < 20; i++) {
            let valid = false;
            let x, z;
            let attempts = 0;

            // Try to find a non-intersecting position
            while (!valid && attempts < 100) {
                x = (random() - 0.5) * 520;
                z = (random() - 0.5) * 520;
                attempts++;

                // Don't spawn on the starting platforms
                if (Math.abs(x) < 45 && z > -75 && z < 30) {
                    continue;
                }

                // Check for intersection with existing boxes
                let intersects = false;
                // Minimum distance to ensure boxes don't intersect
                const minDistance = 42;
                for (let j = 0; j < boxes.length; j++) {
                    const dx = x - boxes[j].position[0];
                    const dz = z - boxes[j].position[2];
                    if (Math.sqrt(dx * dx + dz * dz) < minDistance) {
                        intersects = true;
                        break;
                    }
                }

                if (!intersects) {
                    valid = true;
                }
            }

            if (!valid) continue; // If we couldn't find a safe spot, skip this iteration

            const baseRot = orientations[Math.floor(random() * orientations.length)];
            const spin = Math.floor(random() * 4) * (Math.PI / 2);
            const finalRot = [baseRot[0], baseRot[1] + spin, baseRot[2]];

            const yOffset = getAdjustmentY(cerealBoxExtent, finalRot);

            boxes.push({
                id: i,
                position: [x, yOffset, z],
                rotation: finalRot,
                color: boxColors[i % boxColors.length],
                size: {x: 30, y: 36, z: 12},
            });
        }

        return boxes;
    }, [cerealBoxExtent]);

    // TinCan spawning is now handled server-side
    // The server will spawn 20 tin cans using deterministic seed 43
    // and broadcast their state to all clients
    // Get tinCan IDs from the shared store (populated by server snapshots)
    const tinCanIds = useGameStore(useShallow((state) => Object.keys(state.tinCans || {})));

    const buttonTriggered = useRef(false);
    const geometryRef = useRef(null);

    // Apply shear to make top narrower than bottom
    // The shear matrix shifts X based on Y coordinate
    // Negative shear factor makes the top narrower than the bottom
    useEffect(() => {
        if (geometryRef.current) {
            // makeShear(x, y, z, u, v, w)
            // x shears X based on Y: negative value shifts top inward
            const shearMatrix = new THREE.Matrix4().makeShear(-0.3, 0, 0, 0, 0, 0);
            geometryRef.current.applyMatrix4(shearMatrix);
            geometryRef.current.needsUpdate = true;
        }
    }, [geometryRef]);

    useFrame(() => {
        if (matchPhase === "BATTLE") return;
        const playerPos = getLocalPlayerWorldPos();
        if (!playerPos || !playerPos.x) return;
        const dx = playerPos.x - 0;
        const dz = playerPos.z - -40;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const yInRange = playerPos.y >= 97 && playerPos.y <= 105;
        if (dist < 4 && !buttonTriggered.current && yInRange) {
            buttonTriggered.current = true;
            debugLog("arena", "START BUTTON: DISTANCE TRIGGER — spawning (dist:", dist.toFixed(1), ")");
            useGameStore.getState().spawnPlayerAtRandomLocation();
        } else if (dist >= 6) {
            buttonTriggered.current = false;
        }
    });

    return (
        <>
            {/* 1. Arena Kitchen Table */}
            <RigidBody type="fixed" position={[0, -1, 0]} colliders="cuboid">
                {/* Table Top */}
                <mesh receiveShadow>
                    <boxGeometry position={[0, -1, 0]} args={[600, 2, 600]} />
                    {woodMaterial}
                </mesh>
                {/* Table Sides */}
                <group position={[0, -501, 0]}>
                    <mesh position={[0, 0, 296]}>
                        <planeGeometry args={[596, 1000]} />
                        <meshStandardMaterial color="#eeeeee" roughness={1.0} metalness={0} />
                    </mesh>
                    <mesh position={[0, 0, -296]}>
                        <planeGeometry args={[596, 1000]} />
                        <meshStandardMaterial color="#eeeeee" roughness={1.0} metalness={0} />
                    </mesh>
                    <mesh position={[-296, 0, 0]}>
                        <planeGeometry args={[1000, 596]} />
                        <meshStandardMaterial color="#eeeeee" roughness={1.0} metalness={0} />
                    </mesh>
                    <mesh position={[296, 0, 0]}>
                        <planeGeometry args={[1000, 596]} />
                        <meshStandardMaterial color="#eeeeee" roughness={1.0} metalness={0} />
                    </mesh>
                </group>
            </RigidBody>
            {/* 2. Platform 1 (Spawning Area) */}
            {/* podium riser */}
            <group position={[0, 101.5, 43]} rotation={[0, 0, 0]}>
                {/* SKIN PODIUMS (These are the "Blue walk on buttons" that switch skin) */}
                <SkinPodium character="Avo" position={[-8, 1, 0]} padOffset={[0, -1.5, -5]} />
                <SkinPodium character="Egg" position={[8, 1, 0]} padOffset={[0, -1.5, -6]} />
                <SkinPodium character="HDog" position={[14, 1, 0]} padOffset={[0, -1.5, -6]} />

                <TextDrei
                    position={[0, 0.6, -0.51]}
                    rotation={[0, Math.PI * 1, 0]}
                    fontSize={1.3}
                    color="#afafaf"
                    emissiveIntensity={0}
                    anchorX="center"
                    anchorY="middle"
                    outlineWidth={0.0}
                    opacity="0.5"
                    outlineColor="#9900ff">
                    Choose a skin
                </TextDrei>
                <RigidBody type="fixed" position={[0, 0.8, 0]} colliders="cuboid">
                    <mesh receiveShadow>
                        <extrudeGeometry
                            args={[
                                new THREE.Shape()
                                .moveTo(-23, -1)
                                .lineTo(23, -1)
                                .lineTo(23, 0.5)
                                .lineTo(-23, 0.5)
                                .closePath(),
                                {
                                    depth: 5,
                                    bevelEnabled: true,
                                    bevelThickness: 0.5,
                                    bevelSize: 0.2,
                                    bevelSegments: 12,
                                },
                            ]}
                        />
                        <meshStandardMaterial color="#595c5e" metalness={0.5} roughness={0.3} envMapIntensity={0.8} />
                    </mesh>
                </RigidBody>
            </group>
            {/* 2. Platform 1 floor (Spawning Area) */}
            <RigidBody type="fixed" position={[0, 101, 0]} colliders="cuboid">
                <mesh receiveShadow position={[0, 0, 0]} rotation={[0, 0, 0]}>
                    <boxGeometry args={[49, 0, 99]} />
                    <meshStandardMaterial
                        map={darkWoodTexture}
                        bumpMap={darkWoodBumpTexture}
                        bumpScale={0.4}
                        roughness={0.5}
                    />
                </mesh>
            </RigidBody>
            {/* pendant */}
            {/* pendant light source */}
            <group position={[0, 95, 0]}>
                <mesh position={[15, 0, 35]} rotation={[Math.PI / 2, 0, 0]}>
                    <planeGeometry args={[20, 20]} />
                    <meshStandardMaterial
                        color="#ffffff"
                        emissive="#ffd16f"
                        emissiveIntensity={4}
                        toneMapped={false}
                        transparent
                        opacity={1}
                    />
                </mesh>
                <mesh position={[-15, 0, 35]} rotation={[Math.PI / 2, 0, 0]}>
                    <planeGeometry args={[20, 20]} />
                    <meshStandardMaterial
                        color="#ffffff"
                        emissive="#ffd16f"
                        emissiveIntensity={4}
                        toneMapped={false}
                        transparent
                        opacity={1}
                    />
                </mesh>

                <mesh position={[15, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
                    <planeGeometry args={[20, 20]} />
                    <meshStandardMaterial
                        color="#ffffff"
                        emissive="#ffd16f"
                        emissiveIntensity={4}
                        toneMapped={false}
                        transparent
                        opacity={1}
                    />
                </mesh>
                <mesh position={[-15, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
                    <planeGeometry args={[20, 20]} />
                    <meshStandardMaterial
                        color="#ffffff"
                        emissive="#ffd16f"
                        emissiveIntensity={4}
                        toneMapped={false}
                        transparent
                        opacity={1}
                    />
                </mesh>

                <mesh position={[15, 0, -35]} rotation={[Math.PI / 2, 0, 0]}>
                    <planeGeometry args={[20, 20]} />
                    <meshStandardMaterial
                        color="#ffffff"
                        emissive="#ffd16f"
                        emissiveIntensity={4}
                        toneMapped={false}
                        transparent
                        opacity={1}
                    />
                </mesh>
                <mesh position={[-15, 0, -35]} rotation={[Math.PI / 2, 0, 0]}>
                    <planeGeometry args={[20, 20]} />
                    <meshStandardMaterial
                        color="#ffffff"
                        emissive="#ffd16f"
                        emissiveIntensity={4}
                        toneMapped={false}
                        transparent
                        opacity={1}
                    />
                </mesh>
            </group>
            {/* pendant light shade */}
            <group position={[0, 100, 0]} rotation={[0, 0, 0]}>
                <RigidBody
                    type="fixed"
                    position={[0, 0, -50]}
                    rotation={[22.5 * (Math.PI / 180), 0, 0]}
                    colliders="cuboid">
                    <mesh receiveShadow>
                        <extrudeGeometry
                            args={[
                                new THREE.Shape()
                                .moveTo(-31, -15)
                                .lineTo(31, -15)
                                .lineTo(23.5, 4)
                                .lineTo(-23.5, 4)
                                .closePath(),
                                {
                                    depth: 1,
                                    bevelEnabled: false,
                                },
                            ]}
                        />
                        <meshStandardMaterial color="#25c1ff" metalness={0} roughness={0.3} envMapIntensity={8} />
                    </mesh>
                </RigidBody>
                <RigidBody
                    type="fixed"
                    position={[0, 0, 50]}
                    rotation={[-22.5 * (Math.PI / 180), 0, 0]}
                    colliders="cuboid">
                    <mesh receiveShadow>
                        <extrudeGeometry
                            args={[
                                new THREE.Shape()
                                .moveTo(-31, -15)
                                .lineTo(31, -15)
                                .lineTo(23.5, 4)
                                .lineTo(-23.5, 4)
                                .closePath(),
                                {
                                    depth: 1,
                                    bevelEnabled: false,
                                },
                            ]}
                        />
                        <meshStandardMaterial color="#25c1ff" metalness={0} roughness={0.3} envMapIntensity={8} />
                    </mesh>
                </RigidBody>
                {/* Pendant sides rotated 90deg */}
                <group position={[0, 0, 0]} rotation={[0, 90 * (Math.PI / 180), 0]}>
                    <RigidBody
                        type="fixed"
                        position={[0, 0, -25]}
                        rotation={[22.5 * (Math.PI / 180), 0, 0]}
                        colliders="cuboid">
                        <mesh receiveShadow>
                            <extrudeGeometry
                                args={[
                                    new THREE.Shape()
                                    .moveTo(-55.5, -15)
                                    .lineTo(55.5, -15)
                                    .lineTo(48.5, 4)
                                    .lineTo(-48.5, 4)
                                    .closePath(),
                                    {
                                        depth: 1,
                                        bevelEnabled: false,
                                    },
                                ]}
                            />
                            <meshStandardMaterial color="#25c1ff" metalness={0} roughness={0.3} envMapIntensity={8} />
                        </mesh>
                    </RigidBody>
                    <RigidBody
                        type="fixed"
                        position={[0, 0, 25]}
                        rotation={[-22.5 * (Math.PI / 180), 0, 0]}
                        colliders="cuboid">
                        <mesh receiveShadow>
                            <extrudeGeometry
                                args={[
                                    new THREE.Shape()
                                    .moveTo(-55.5, -15)
                                    .lineTo(55.5, -15)
                                    .lineTo(48.5, 4)
                                    .lineTo(-48.5, 4)
                                    .closePath(),
                                    {
                                        depth: 1,
                                        bevelEnabled: false,
                                    },
                                ]}
                            />
                            <meshStandardMaterial color="#25c1ff" metalness={0} roughness={0.3} envMapIntensity={8} />
                        </mesh>
                    </RigidBody>
                </group>
            </group>
            {/* pendant light cables */}
            <group position={[0, 201, 0]}>
                <RigidBody type="fixed" position={[-24, 0, -49]} rotation={[0, 0, 0]} colliders="cuboid">
                    <mesh>
                        <boxGeometry args={[1, 200, 1]} />
                        <meshStandardMaterial color="#dce5eb" metalness={0.9} roughness={0.01} envMapIntensity={2} />
                    </mesh>
                </RigidBody>
                <RigidBody type="fixed" position={[24, 0, -49]} rotation={[0, 0, 0]} colliders="cuboid">
                    <mesh>
                        <boxGeometry args={[1, 200, 1]} />
                        <meshStandardMaterial color="#dce5eb" metalness={0.9} roughness={0.01} envMapIntensity={2} />
                    </mesh>
                </RigidBody>
                <RigidBody type="fixed" position={[-24, 0, 49]} rotation={[0, 0, 0]} colliders="cuboid">
                    <mesh>
                        <boxGeometry args={[1, 200, 1]} />
                        <meshStandardMaterial color="#dce5eb" metalness={0.9} roughness={0.01} envMapIntensity={2} />
                    </mesh>
                </RigidBody>
                <RigidBody type="fixed" position={[24, 0, 49]} rotation={[0, 0, 0]} colliders="cuboid">
                    <mesh>
                        <boxGeometry args={[1, 200, 1]} />
                        <meshStandardMaterial color="#dce5eb" metalness={0.9} roughness={0.01} envMapIntensity={2} />
                    </mesh>
                </RigidBody>
            </group>
            {/* Carpet Runner */}
            <mesh position={[0, 101.07, 0]} receiveShadow>
                <boxGeometry args={[4, 0.12, 80]} />
                <meshStandardMaterial color="#880000" roughness={0.8} />
            </mesh>
            <ArenaLightRays />
            {/* START BUTTON (Central on Platform 1) — direct distance-based trigger */}
            {matchPhase !== "BATTLE" && (
                <group position={[0, 101.17, -40]}>
                    <TextDrei
                        position={[0, 5, -8]}
                        rotation={[0, Math.PI * 180, 0]}
                        fontSize={2.5}
                        color="#9900ff"
                        emissive="#c56eff"
                        emissiveIntensity={4}
                        anchorX="center"
                        anchorY="middle"
                        outlineWidth={0.05}
                        outlineColor="#9900ff">
                        JOIN BATTLE
                    </TextDrei>
                    <mesh position={[0, 0, 0]}>
                        <boxGeometry args={[6, 0.3, 6]} />
                        <meshStandardMaterial
                            color="#9900ff"
                            emissive="#c56eff"
                            emissiveIntensity={4}
                            toneMapped={false}
                            transparent
                            opacity={1}
                        />
                    </mesh>
                </group>
            )}
            {/* 5. Cereal Box Obstacles (Individual Meshes with Custom Shader) */}
            {cerealBoxes.map((box) => (
                <CerealBoxMesh
                    key={`mesh-${box.id}`}
                    geometry={cerealBoxGeometry}
                    material={cerealBoxMaterial}
                    texture={munchiesTexture}
                    position={box.position}
                    rotation={box.rotation}
                    color={box.color}
                />
            ))}
            {/* TinCan Obstacles (visual + physics combined) */}
            {tinCanIds.map((tinCanId) => (
                <TinCanPhysics key={tinCanId} tinCanId={tinCanId} />
            ))}
            {/* 6. Cereal Box Physics */}
            {cerealBoxes.map((box) => (
                <CerealBoxPhysics key={box.id} position={box.position} rotation={box.rotation} boxSize={box.size} />
            ))}
            {/* 7. Power-Up Coins */}
            <PowerUpManager />
        </>
    );
}
