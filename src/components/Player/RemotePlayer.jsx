import React, {useRef, useMemo, useEffect} from "react";
import {useFrame} from "@react-three/fiber";
import * as THREE from "three";
import {RigidBody, CapsuleCollider} from "@react-three/rapier";
import {Billboard, Text} from "@react-three/drei";
import PlayerModel from "./PlayerModel.jsx";
import {debugLog} from "../../utils/debugLog.js";
import {INTERPOLATION_TICK_OFFSET} from "../../../server/config/botConfig.js";

// Quantization constants (must match server)
const POS_QUANTIZATION = 0.01; // 0.01 precision for position
const ROT_QUANTIZATION = Math.PI / 180; // 1 degree precision for rotation

function dequantizePosition(pos) {
    return pos; // Already quantized to 0.01, no further decoding needed
}

function dequantizeRotation(rot) {
    return rot; // Already quantized to 1°, no further decoding needed
}

/**
 * THE REMOTE PLAYER
 * Renders other players' characters and smooths their movement.
 * Uses tick-based interpolation with INTERPOLATION_TICK_OFFSET buffer for smooth rendering.
 * Handles delta-compressed snapshots: reconstructs full state from delta + base snapshot.
 *
 * Data format expected from server snapshot:
 *   data.pos     : [x, y, z] position array (quantized to 0.01)
 *   data.vel     : [vx, vy, vz] velocity array (optional)
 *   data.rot     : rotation angle (y-axis, quantized to 1°)
 *   data.groundY : ground height for Y correction (optional)
 *   data.id      : player ID string
 *   data.tick    : server tick number (optional)
 *   data.anim    : animation state object (optional)
 *   data.skin    : skin override (optional)
 *   data.username: player username (optional, for non-bot players)
 *   data.full    : boolean, true if full state (not delta)
 *   data.unchanged: boolean, true if delta with no changes (heartbeat)
 */
export default function RemotePlayer({data}) {
    const groupRef = useRef();
    const firstLoad = useRef(true);
    const buffer = useRef([]); // [{ pos: THREE.Vector3, vel: THREE.Vector3, rot, facingRot (from server rot), groundY, t, serverTick, full }]
    const lastFullState = useRef({}); // id -> full reconstructed state
    const targetPos = useMemo(() => new THREE.Vector3(), []);
    const targetQuat = useMemo(() => new THREE.Quaternion(), []);
    const lastVel = useMemo(() => new THREE.Vector3(), []);
    const lastPacketTime = useRef(0);
    const lastBotLocLogRef = useRef(0); // TEMP BOT LOCATION DIAGNOSTIC
    // Tick-based interpolation: target latestServerTick - INTERPOLATION_TICK_OFFSET
    // Physics runs at 60Hz (16.67ms/tick), so 3 ticks = ~50ms buffer

    // Normalize data from server to ensure consistent shape
    // Handles both full snapshots and delta-compressed snapshots
    const normalizedData = useMemo(() => {
        if (!data) return null;

        const isBot = data.id?.startsWith("bot-");
        // Determine if this is a delta snapshot (not full state)
        // Humans: isDelta = !data.full
        // Bots: isDelta = !data.full (removed !isBot guard that was preventing delta detection)
        const isDelta = !data.full;
        const isUnchanged = data.unchanged === true;

        // Start with previous full state for this entity (for delta reconstruction)
        const prevState = lastFullState.current[data.id] || {};

        // Handle both array pos [x,y,z] and object pos {x,y,z}
        let pos = prevState.pos || [0, 0, 0];
        if (data.pos !== undefined) {
            if (Array.isArray(data.pos) && data.pos.length >= 3) {
                pos = dequantizePosition([data.pos[0], data.pos[1], data.pos[2]]);
            } else if (data.pos && typeof data.pos === "object") {
                pos = dequantizePosition([data.pos.x ?? 0, data.pos.y ?? 0, data.pos.z ?? 0]);
            }
        }

        let vel = prevState.vel || [0, 0, 0];
        if (data.vel !== undefined) {
            vel = [
                Number.isFinite(data.vel[0]) ? data.vel[0] : 0,
                Number.isFinite(data.vel[1]) ? data.vel[1] : 0,
                Number.isFinite(data.vel[2]) ? data.vel[2] : 0,
            ];
        }

        let rot = prevState.rot ?? 0;
        if (data.rot !== undefined) {
            rot = dequantizeRotation(Number(data.rot));
        }

        let facingRot = prevState.facingRot ?? rot;
        if (data.facingRot !== undefined) {
            facingRot = dequantizeRotation(Number(data.facingRot));
        }

        const groundY = Number.isFinite(data.groundY) ? data.groundY : prevState.groundY ?? -1;
        const tick = data.tick !== undefined ? data.tick : prevState.tick ?? 0;
        const anim = data.anim !== undefined ? data.anim : prevState.anim || {};
        const skin = data.skin || prevState.skin || "egg";
        const username = data.username || (data.id?.startsWith("bot-") ? data.name : null) || prevState.username;

        // Store reconstructed full state for next delta
        const fullState = {pos, vel, rot, facingRot, groundY, tick, anim, skin, username};
        lastFullState.current[data.id] = fullState;

        // Compute moveDir from velocity vector for bots (instead of hardcoded "for")
        // vel is [vx, vy, vz] - we use horizontal components vx, vz
        let moveDir = "for";
        if (vel && (vel[0] !== 0 || vel[2] !== 0)) {
            const angle = Math.atan2(vel[0], vel[2]); // angle from forward (z-axis)
            const deg = ((angle * 180) / Math.PI + 360) % 360;
            if (deg >= 45 && deg < 135) moveDir = "right";
            else if (deg >= 135 && deg < 225) moveDir = "back";
            else if (deg >= 225 && deg < 315) moveDir = "left";
            else moveDir = "for";
        }

        return {
            pos,
            vel,
            rot,
            facingRot,
            groundY,
            tick,
            anim,
            skin,
            username,
            full: data.full,
            unchanged: isUnchanged,
            moveDir,
        };
    }, [data]);

    // 1. UPDATE BUFFER: When new data arrives, add it to the list.
    // Drop corrupt snapshots — a single NaN pos poisons lerpVectors, then
    // setNextKinematicTranslation(NaN) traps WASM ("unreachable") and corrupts
    // the whole world (all later steps throw + aliasing panics).
    useEffect(() => {
        if (!normalizedData) return;

        const {pos, vel, rot, groundY, tick, anim, skin, username} = normalizedData;
        const [px, py, pz] = pos;

        if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) return;
        if (!Number.isFinite(rot)) return;
        if (Math.abs(px) > 10000 || Math.abs(py) > 10000 || Math.abs(pz) > 10000) return;

        // --- TEMP BOT LOCATION DIAGNOSTIC ---
        if (String(data.id).startsWith("bot-")) {
            const now = Date.now();
            if (now - lastBotLocLogRef.current > 1000) {
                lastBotLocLogRef.current = now;
                debugLog(
                    "bot",
                    "[BOT RENDER] id=%s pos=(%s, %s, %s) groundY=%s",
                    data.id,
                    px.toFixed(2),
                    py.toFixed(2),
                    pz.toFixed(2),
                    groundY
                );
            }
        }
        // --- END TEMP BOT LOCATION DIAGNOSTIC ---

        //console.log(`[REMOTEPLAYER BUFFER] player=${data.id} posY=${py.toFixed(2)} bufferLen=${buffer.current.length}`);

        buffer.current.push({
            pos: new THREE.Vector3(px, py, pz),
            vel: new THREE.Vector3(
                Number.isFinite(vel[0]) ? vel[0] : 0,
                Number.isFinite(vel[1]) ? vel[1] : 0,
                Number.isFinite(vel[2]) ? vel[2] : 0
            ),
            rot,
            facingRot: Number.isFinite(normalizedData.facingRot) ? normalizedData.facingRot : rot, // Server sends facingRot for model alignment
            groundY,
            t: Date.now(),
            serverTick: tick,
            full: normalizedData.full,
            unchanged: normalizedData.unchanged,
        });

        // Track last packet time for extrapolation
        lastPacketTime.current = Date.now();

        // Keep buffer lean - 8 snapshots for 300-400ms jitter buffer at 20Hz
        if (buffer.current.length > 8) buffer.current.shift();
    }, [normalizedData, data]);

    useFrame((_state, _delta) => {
        if (!groupRef.current || !normalizedData || buffer.current.length === 0) return;

        // 2. TICK-BASED INTERPOLATION: Find the right spot by serverTick
        // Target: latestServerTick - INTERPOLATION_TICK_OFFSET (3 ticks = ~50ms at 60Hz)
        const latestServerTick = buffer.current[buffer.current.length - 1].serverTick;
        const targetTick = latestServerTick - INTERPOLATION_TICK_OFFSET;

        // Check if packets are stalled (no new data within 100ms)
        const timeSinceLastPacket = Date.now() - lastPacketTime.current;
        const packetsStalled = timeSinceLastPacket > 100;

        let interpolatedGroundY = -1;
        if (buffer.current.length >= 2) {
            let i = 0;
            for (; i < buffer.current.length - 1; i++) {
                if (buffer.current[i + 1].serverTick > targetTick) break;
            }

            const p0 = buffer.current[i];
            const p1 = buffer.current[i + 1];

            if (p0 && p1 && p0.serverTick !== p1.serverTick) {
                const denom = p1.serverTick - p0.serverTick;
                const rawFraction = Number.isFinite(denom) && denom !== 0 ? (targetTick - p0.serverTick) / denom : 0;
                const fraction = THREE.MathUtils.clamp(Number.isFinite(rawFraction) ? rawFraction : 0, 0, 1);
                targetPos.lerpVectors(p0.pos, p1.pos, fraction);

                // Interpolate groundY between snapshots to prevent Y-axis jumps
                const groundY0 = Number.isFinite(p0.groundY) ? p0.groundY : -1;
                const groundY1 = Number.isFinite(p1.groundY) ? p1.groundY : -1;
                if (groundY0 >= 0 && groundY1 >= 0) {
                    interpolatedGroundY = groundY0 + (groundY1 - groundY0) * fraction;
                } else if (groundY1 >= 0) {
                    interpolatedGroundY = groundY1;
                } else if (groundY0 >= 0) {
                    interpolatedGroundY = groundY0;
                }

                const q0 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p0.facingRot);
                const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p1.facingRot);
                targetQuat.slerpQuaternions(q0, q1, fraction);

                // Store last velocity for extrapolation
                lastVel.copy(p1.vel);
            }
        } else {
            targetPos.copy(buffer.current[0].pos);
            lastVel.copy(buffer.current[0].vel);
            const soloRot = Number(buffer.current[0].facingRot ?? buffer.current[0].rot);
            targetQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Number.isFinite(soloRot) ? soloRot : 0);

            // Use groundY from single snapshot
            const singleGroundY = Number.isFinite(buffer.current[0].groundY) ? buffer.current[0].groundY : -1;
            if (singleGroundY >= 0) {
                interpolatedGroundY = singleGroundY;
            }
        }

        // 3. VELOCITY EXTRAPOLATION: When packets stall, extrapolate using last known velocity
        if (packetsStalled && buffer.current.length > 0) {
            const lastPacket = buffer.current[buffer.current.length - 1];
            const dt = timeSinceLastPacket / 1000; // seconds
            // Cap extrapolation to prevent runaway (max 500ms)
            const safeDt = Math.min(dt, 0.5);
            targetPos.copy(lastPacket.pos).addScaledVector(lastVel, safeDt);
        }

        // 4. APPLY KINEMATIC MOVEMENT
        // Instead of impulses, we tell Rapier exactly where to put the body next frame.
        // This resolves desync instantly without jitter.
        // Never pass live THREE objects straight in: snapshot to plain numbers so a
        // corrupt buffer entry can't trap WASM with NaN ("unreachable").

        // Ground-aware Y correction: use interpolated groundY when available
        // Capsule: halfHeight=1.5, radius=1, bottom at center - 2.5.
        // When standing on floor (y=0), capsule bottom at y=0, center at y=2.5.
        if (interpolatedGroundY >= 0) {
            targetPos.y = interpolatedGroundY + 2.5; // capsule center sits at correct height
        }

        try {
            if (![targetPos.x, targetPos.y, targetPos.z].every(Number.isFinite)) return;
            if (![targetQuat.x, targetQuat.y, targetQuat.z, targetQuat.w].every(Number.isFinite)) return;
            //console.log(`[REMOTEPLAYER APPLY] player=${data.id} targetPosY=${targetPos.y.toFixed(2)}`);
            groupRef.current.setNextKinematicTranslation({x: targetPos.x, y: targetPos.y, z: targetPos.z});
            groupRef.current.setNextKinematicRotation({
                x: targetQuat.x,
                y: targetQuat.y,
                z: targetQuat.z,
                w: targetQuat.w,
            });

            if (firstLoad.current) {
                groupRef.current.setTranslation({x: targetPos.x, y: targetPos.y, z: targetPos.z}, true);
                firstLoad.current = false;
            }
        } catch {
            // A poisoned world throws on every write — drop the buffer so the next
            // good snapshot can re-seed instead of replaying the corrupt one.
            buffer.current.length = 0;
        }
    });

    return (
        <RigidBody
            ref={groupRef}
            type="kinematicPosition"
            colider={true}
            userData={{
                type: "remote-player",
                id: normalizedData?.id,
                isSliding: normalizedData?.anim?.sl,
            }}>
            {/* UNIFIED COLLIDER position y=0; y=-2.5 will cause the collider to embed in the ground */}
            <CapsuleCollider args={[1.5, 1]} />

            {/* Floating name tag — billboarded so it always faces the camera */}
            {/* Bots show their bot name, human players show their username */}
            {/* Small font, No outline, position y=3.5 */}
            {(normalizedData?.id?.startsWith("bot-") && normalizedData?.name) ||
                (normalizedData?.username && !normalizedData?.id?.startsWith("bot-") && (
                    <Billboard position={[0, 3.5, 0]}>
                        <Text fontSize={0.7} color="#ffffff" anchorX="center" anchorY="middle">
                            {normalizedData?.id?.startsWith("bot-") ? normalizedData?.name : normalizedData?.username}
                        </Text>
                    </Billboard>
                ))}
            {/* Group for remote playerModel position y=-2.5; y=0 will leave the player hovering of the ground. */}
            <group position={[0, -2.5, 0]}>
                <PlayerModel
                    isMoving={normalizedData?.anim?.mv}
                    moveDir={normalizedData?.moveDir ?? normalizedData?.anim?.dir}
                    isSprinting={normalizedData?.anim?.spr}
                    jumpPhase={normalizedData?.anim?.jp}
                    isSliding={normalizedData?.anim?.sl}
                    skinOverride={normalizedData?.skin || "egg"}
                />
            </group>
        </RigidBody>
    );
}
