import {useEffect, useRef, useState} from "react";
import {useFrame} from "@react-three/fiber";
import {RigidBody} from "@react-three/rapier";
import * as THREE from "three";
import {POWERUP_COLLECT_DISTANCE} from "../../../config/playerConfig.js";
import {debugLog} from "../../../utils/debugLog.js";

const _playerPos = new THREE.Vector3();
export const setLocalPlayerWorldPos = (v) => _playerPos.copy(v);
// Read-only accessor so CPU bots can chase the human player without duplicating position state
export const getLocalPlayerWorldPos = () => _playerPos;

// The player's horizontal velocity, published alongside position so bots can run a
// Newtonian impact resolution (who's driving into whom) instead of blindly
// knocking back anything they touch. units/sec.
const _playerVel = new THREE.Vector3();
export const setLocalPlayerWorldVel = (v) => _playerVel.set(v?.x ?? 0, v?.y ?? 0, v?.z ?? 0);
export const getLocalPlayerWorldVel = () => _playerVel;

// Live registry of hovering power-up tokens so CPU bots can seek them out.
// PowerUpManager owns spawn state locally, so each PowerUpCoin publishes its
// ground-plane position here on mount and removes it on collect/unmount.
const _activePowerUps = new Map();
let _powerUpIdCounter = 0;
export const registerPowerUp = (id, pos) => {
    _activePowerUps.set(id, pos);
};
export const unregisterPowerUp = (id) => {
    _activePowerUps.delete(id);
};
export const getActivePowerUps = () => Array.from(_activePowerUps.values());

const CATEGORY_CONFIG = {
    jump: {iconColor: "#00ff88", label: "Jump"},
    speed: {iconColor: "#ff8800", label: "Speed"},
    dash: {iconColor: "#4488ff", label: "Dash"},
    slide: {iconColor: "#ff44ff", label: "Slide"},
};

const RARITY_CONFIG = {
    bronze: {color: "#A37750", scale: 1.0, metalness: 0.9, roughness: 0.1},
    silver: {color: "#D0D0D0", scale: 1.1, metalness: 0.93, roughness: 0.1},
    gold: {color: "#FFE040", scale: 1.2, metalness: 0.98, roughness: 0.05},
    diamond: {color: "#CBF4FF", scale: 1.3, metalness: 1.0, roughness: 0.05},
};

const COLLECT_DISTANCE = POWERUP_COLLECT_DISTANCE;
const COIN_COLLISION_GROUPS = 0x00000002;
const ICON_SIZE = 512;
const ROTATION_DEG = -90;

// ---------------------------------------------------------------------------
// SVG → emissive + bump textures
// ---------------------------------------------------------------------------

function renderIconTextures(svgUrl) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const drawSize = ICON_SIZE * 0.75;

            // Emissive map: white icon on black — multiplied by emissive color in material
            const emissiveCanvas = document.createElement("canvas");
            emissiveCanvas.width = ICON_SIZE;
            emissiveCanvas.height = ICON_SIZE;
            const eCtx = emissiveCanvas.getContext("2d");
            eCtx.fillStyle = "#000000";
            eCtx.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
            eCtx.save();
            eCtx.translate(ICON_SIZE / 2, ICON_SIZE / 2);
            eCtx.rotate((ROTATION_DEG * Math.PI) / 180);
            eCtx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
            eCtx.restore();

            const emissiveTex = new THREE.CanvasTexture(emissiveCanvas);
            emissiveTex.colorSpace = THREE.SRGBColorSpace;
            emissiveTex.needsUpdate = true;

            // Bump map: white icon on black with drop shadow
            const bumpCanvas = document.createElement("canvas");
            bumpCanvas.width = ICON_SIZE;
            bumpCanvas.height = ICON_SIZE;
            const bCtx = bumpCanvas.getContext("2d");
            bCtx.fillStyle = "#000000";
            bCtx.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
            bCtx.save();
            bCtx.shadowColor = "rgba(0,0,0,0.8)";
            bCtx.shadowBlur = 8;
            bCtx.shadowOffsetX = 3;
            bCtx.shadowOffsetY = 3;
            bCtx.translate(ICON_SIZE / 2, ICON_SIZE / 2);
            bCtx.rotate((ROTATION_DEG * Math.PI) / 180);
            bCtx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
            bCtx.restore();
            bCtx.save();
            bCtx.translate(ICON_SIZE / 2, ICON_SIZE / 2);
            bCtx.rotate((ROTATION_DEG * Math.PI) / 180);
            bCtx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
            bCtx.restore();

            const bumpTex = new THREE.CanvasTexture(bumpCanvas);
            bumpTex.colorSpace = THREE.NoColorSpace;
            bumpTex.needsUpdate = true;

            resolve({emissiveTex, bumpTex});
        };
        img.src = svgUrl;
    });
}

// One emissive+bump pair per category (shared across rarities)
const iconData = {};
const iconPromises = Object.entries({
    jump: "materials/items/powerup.jump.svg",
    speed: "materials/items/powerup.run.svg",
    dash: "materials/items/powerup.dash.svg",
    slide: "materials/items/powerup.slide.svg",
}).map(([cat, url]) =>
    renderIconTextures(url).then((data) => {
        iconData[cat] = data;
    })
);

export function waitForIcons() {
    return Promise.all(iconPromises);
}

// ---------------------------------------------------------------------------
// PowerUpCoin
// ---------------------------------------------------------------------------

export function PowerUpCoin({spawnPosition = [0, 50, 0], category = "speed", rarity = "bronze", onCollected}) {
    const rigidRef = useRef();
    const standRef = useRef();
    const wobbleRef = useRef();
    const coinRef = useRef();
    const [phase, setPhase] = useState("dropping");
    const dropProgress = useRef(0);
    const floatPhase = useRef(Math.random() * Math.PI * 2);
    const targetY = 1.5;

    const rarityCfg = RARITY_CONFIG[rarity] ?? RARITY_CONFIG.bronze;
    const catCfg = CATEGORY_CONFIG[category] ?? CATEGORY_CONFIG.speed;
    const icon = iconData[category] ?? iconData.speed;
    const coinIdRef = useRef(0);
    if (coinIdRef.current === 0) coinIdRef.current = ++_powerUpIdCounter;
    // Throttles collection requests so a rejected attempt (server still sees a
    // slightly stale position) can be retried without spamming the socket.
    const lastCollectRequestRef = useRef(-Infinity);

    // Publish this token's ground-plane position so CPU bots can seek it;
    // remove it on unmount so stale entries never linger.
    useEffect(() => {
        const id = coinIdRef.current;
        registerPowerUp(id, {
            x: spawnPosition[0],
            y: targetY,
            z: spawnPosition[2],
        });
        return () => unregisterPowerUp(id);
    }, [spawnPosition]);

    useFrame((state, delta) => {
        if (!rigidRef.current) return;

        if (phase === "dropping") {
            dropProgress.current += delta * 0.67;
            if (dropProgress.current >= 1) {
                dropProgress.current = 1;
                setPhase("hovering");
            }
            const t = dropProgress.current;
            const y = spawnPosition[1] + (targetY - spawnPosition[1]) * (t * t);
            rigidRef.current.setTranslation({x: spawnPosition[0], y, z: spawnPosition[2]}, true);
        }

        // Only allow pickup once the token has finished dropping and is hovering.
        if (phase === "hovering") {
            if (wobbleRef.current) {
                const t = state.clock.elapsedTime * 2.0 + floatPhase.current;
                wobbleRef.current.position.y = Math.sin(t) * 0.25;
                wobbleRef.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.8) * 0.15;
                wobbleRef.current.rotation.z = Math.cos(state.clock.elapsedTime * 0.6) * 0.1;
            }
            if (coinRef.current) {
                coinRef.current.rotation.z += delta * 2.5;
            }

            const coinPos = rigidRef.current.translation();
            const dx = coinPos.x - _playerPos.x;
            const dz = coinPos.z - _playerPos.z;
            const distSq = dx * dx + dz * dz;
            const collectDistSq = COLLECT_DISTANCE * COLLECT_DISTANCE;
            // Ask the server to collect (throttled). The server validates reach
            // on the ground plane only and removes the coin for everyone via
            // `powerUpCollected`; if it rejects, the coin stays and we may retry.
            // Fix 3: Reduced throttle from 0.5s to 0.1s for faster retry on rejection
            const withinReach = distSq < collectDistSq;
            const throttleElapsed = state.clock.elapsedTime - lastCollectRequestRef.current >= 0.1;

            if (withinReach) {
                debugLog(
                    "powerup",
                    `[CLIENT] Coin ${coinIdRef.current} within reach: dist=${Math.sqrt(distSq).toFixed(
                        2
                    )}, threshold=${COLLECT_DISTANCE}, throttleElapsed=${throttleElapsed}`
                );
            }

            if (withinReach && throttleElapsed) {
                lastCollectRequestRef.current = state.clock.elapsedTime;
                debugLog("powerup", `[CLIENT] Coin ${coinIdRef.current} sending collectPowerUp request`);
                // Send player position with request so server can validate against client's position
                onCollected?.({x: _playerPos.x, z: _playerPos.z});
            }
            // Fix 3b: Immediate retry on server rejection - reset throttle when coin is still present
            // This allows rapid retry if server rejected due to stale position
            if (withinReach && !throttleElapsed && state.clock.elapsedTime - lastCollectRequestRef.current >= 0.05) {
                // If we're still in reach but throttled, check if we should force retry
                // (server may have rejected our last attempt due to stale position)
                lastCollectRequestRef.current = state.clock.elapsedTime - 0.1; // Allow immediate retry next frame
                debugLog("powerup", `[CLIENT] Coin ${coinIdRef.current} throttle reset for immediate retry`);
            }
        }
    });

    return (
        <RigidBody ref={rigidRef} type="fixed" position={spawnPosition} collisionGroups={COIN_COLLISION_GROUPS}>
            <group ref={standRef} rotation={[Math.PI / 2, 0, 0]}>
                <group ref={wobbleRef}>
                    <mesh ref={coinRef} scale={rarityCfg.scale} castShadow receiveShadow>
                        <cylinderGeometry args={[0.5, 0.5, 0.12, 32]} />
                        <meshPhysicalMaterial
                            color={rarityCfg.color}
                            metalness={rarityCfg.metalness}
                            roughness={rarityCfg.roughness}
                            emissiveMap={icon.emissiveTex}
                            emissive={catCfg.iconColor}
                            emissiveIntensity={2}
                            bumpMap={icon.bumpTex}
                            bumpScale={2.4}
                            envMapIntensity={3}
                            clearcoat={1.0}
                            clearcoatRoughness={0.5}
                        />
                    </mesh>
                </group>
            </group>
        </RigidBody>
    );
}
