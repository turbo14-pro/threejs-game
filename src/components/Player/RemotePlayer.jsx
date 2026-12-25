import React, {useRef, useMemo, useEffect} from "react";
import {useFrame} from "@react-three/fiber";
import * as THREE from "three";
import {RigidBody, CapsuleCollider} from "@react-three/rapier";
import {Billboard, Text} from "@react-three/drei";
import PlayerModel from "./PlayerModel.jsx";
import {debugLog} from "../../utils/debugLog.js";
import {INTERPOLATION_TICK_OFFSET} from "../../../server/config/botConfig.js";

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

// Remote players are server-authoritative: they never compute teleport targets.
// Positions are interpolated from snapshots, and the first-load setTranslation is
// a one-time snap to the first snapshot. TeleportManager's computeTeleportTarget
// is for the local player's random spawn/respawn target, and
// sanitizeTeleportTarget would incorrectly clamp legitimate fall positions here.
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
    // Animation state ref — passed to PlayerModel so animations update every frame
    // without relying on React re-renders (useFrame doesn't trigger re-renders).
    const animStateRef = useRef({
        isMoving: false,
        moveDir: "for",
        isSprinting: false,
        jumpPhase: "none",
        isSliding: false,
        hSpeed: 0,
    });
    // Tick-based interpolation: target latestServerTick - INTERPOLATION_TICK_OFFSET
    // Physics runs at 60Hz (16.67ms/tick), so 3 ticks = ~50ms buffer

    // Normalize data from server to ensure consistent shape
    // Handles both full snapshots and delta-compressed snapshots
    const normalizedData = useMemo(() => {
        if (!data) return null;

        // Determine if this is a delta snapshot (not full state)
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

        const groundY = Number.isFinite(data.groundY) ? data.groundY : prevState.groundY ?? -1;
        const tick = data.tick !== undefined ? data.tick : prevState.tick ?? 0;
        const anim = data.anim !== undefined ? data.anim : prevState.anim || {};
        const skin = data.skin || prevState.skin || "egg";
        const username = data.username || (data.id?.startsWith("bot-") ? data.name : null) || prevState.username;

        // Store reconstructed full state for next delta
        const fullState = {pos, vel, rot, groundY, tick, anim, skin, username};
        lastFullState.current[data.id] = fullState;

        return {pos, vel, rot, groundY, tick, anim, skin, username, full: data.full, unchanged: isUnchanged};
    }, [data]);

    // 1. UPDATE BUFFER: When new data arrives, add it to the list.
    // Drop corrupt snapshots — a single NaN pos poisons lerpVectors, then
    // setNextKinematicTranslation(NaN) traps WASM ("unreachable") and corrupts
    // the whole world (all later steps throw + aliasing panics).
    useEffect(() => {
        if (!normalizedData) return;

        const {pos, vel, rot, groundY, tick} = normalizedData;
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
            facingRot: Number.isFinite(data.rot) ? data.rot : rot, // Server sends single 'rot' field
            groundY,
            t: Date.now(),
            serverTick: tick,
            full: normalizedData.full,
            unchanged: normalizedData.unchanged,
        });

        // Track last packet time for extrapolation
        lastPacketTime.current = Date.now();

        // Keep buffer lean - 3 snapshots for 50ms jitter buffer
        if (buffer.current.length > 3) buffer.current.shift();
    }, [normalizedData, data]);

    useFrame((_state, _delta) => {
        if (!groupRef.current || !normalizedData || buffer.current.length === 0) return;

        // Update animStateRef from server-provided animation data so PlayerModel
        // can switch animations every frame (useFrame doesn't trigger re-renders).
        const anim = normalizedData.anim || {};
        animStateRef.current = {
            isMoving: anim.mv === true,
            moveDir: anim.dir || "for",
            isSprinting: anim.spr === true,
            jumpPhase: anim.jp || "none",
            isSliding: anim.sl === true,
            hSpeed: 0, // Remote players: hSpeed not provided by server snapshot
        };

        // 2. TICK-BASED INTERPOLATION: Find the right spot by serverTick
        // Target: latestServerTick - INTERPOLATION_TICK_OFFSET (3 ticks = ~50ms at 60Hz)
        const latestServerTick = buffer.current[buffer.current.length - 1].serverTick;
        const targetTick = latestServerTick - INTERPOLATION_TICK_OFFSET;

        // Check if packets are stalled (no new data within 100ms)
        const timeSinceLastPacket = Date.now() - lastPacketTime.current;
        const packetsStalled = timeSinceLastPacket > 100;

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

        // Ground-aware Y correction: when the remote player is grounded, snap Y to
        // server groundY + capsule center height (2.5) so the capsule center is at
        // the correct height. Capsule: halfHeight=1.5, radius=1, bottom at center - 2.5.
        // When standing on floor (y=0), capsule bottom at y=0, center at y=2.5.
        const latest = buffer.current[buffer.current.length - 1];
        if (latest && latest.groundY >= 0) {
            targetPos.y = latest.groundY + 2.5; // capsule center sits at correct height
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
            <CapsuleCollider args={[1.5, 1]} />

            {/* Floating name tag — billboarded so it always faces the camera */}
            {/* Bots show their bot name, human players show their username */}
            {/* Small font, No outline, position y=5.5 */}
            {(normalizedData?.id?.startsWith("bot-") && normalizedData?.name) ||
                (normalizedData?.username && !normalizedData?.id?.startsWith("bot-") && (
                    <Billboard position={[0, 3.5, 0]}>
                        <Text fontSize={0.7} color="#ffffff" anchorX="center" anchorY="middle">
                            {normalizedData?.id?.startsWith("bot-") ? normalizedData?.name : normalizedData?.username}
                        </Text>
                    </Billboard>
                ))}

            <group position={[0, -2.5, 0]}>
                <PlayerModel animStateRef={animStateRef} skinOverride={normalizedData?.skin || "egg"} />
            </group>
        </RigidBody>
    );
}
