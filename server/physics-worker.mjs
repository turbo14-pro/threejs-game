/**
 * Physics Worker — runs Rapier physics simulation at 60Hz in a separate thread.
 * Communicates with main thread via postMessage.
 *
 * Input from main thread: { type: 'input', playerId, input, camRot, tick }
 * Output to main thread: { type: 'snapshot', players: [...], serverTick }
 */
import {parentPort, workerData} from "worker_threads";
import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import {debugLog} from "../src/utils/debugLog.js";

// Initialize Rapier (synchronous in worker)
await RAPIER.init();

// Physics constants
const gravity = {x: 0.0, y: -90.81, z: 0.0};
const world = new RAPIER.World(gravity);
world.timestep = 1 / 60; // 60Hz simulation (doubled from 30Hz for smoother physics)

// Create event queue for contact events (Rapier 0.13+ API)
const eventQueue = new RAPIER.EventQueue(true);

// Add floor body to prevent players falling through
const floorBodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1, 0);
const floorBody = world.createRigidBody(floorBodyDesc);
world.createCollider(RAPIER.ColliderDesc.cuboid(300, 1, 300), floorBody);

// Add lobby platform collider (matches Arena.jsx Platform 1 at y=100)
const lobbyPlatformBodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(0, 100, 0);
const lobbyPlatformBody = world.createRigidBody(lobbyPlatformBodyDesc);
world.createCollider(RAPIER.ColliderDesc.cuboid(35, 1, 15), lobbyPlatformBody);

// Shared config (imported from main thread via workerData)
const {PLAYER_BASELINE} = workerData;

// Import shared physics functions
import {
    computeVelocity,
    isGrounded,
    getGroundY,
    getJumpVelocity,
    getAirJumpVelocity,
    getDashSpeed,
    getSlideSpeed,
    getSpeed,
} from "../src/utils/baseGame.js";

// Import power-up effects/durations for jump count and lifetime handling
import {POWERUP_DURATIONS, POWERUP_EFFECTS} from "../src/config/playerConfig.js";
import {isPowerUpExpired, getSpeedMultiplier, normalizePowerUp} from "./powerUpEffects.js";

// --- TINCAN STATE (authoritative server simulation) ---
// Map of tinCanId -> { body, pos, rot, vel, color, isGrounded, spawnPos }
const tinCans = new Map();

// Maximum number of tinCans to simulate (matching Arena.jsx default of 20)
const MAX_TIN_CANS = 20;

// Initialize TinCans with deterministic seed
// Matching Arena.jsx placement logic for consistent multiplayer spawning
// seed: integer seed for deterministic random placement
// eslint-disable-next-line no-unused-vars -- called via worker message handler
function initializeTinCans(seed) {
    debugLog(`[WORKER] Initializing TinCans with seed ${seed}`);

    // Use seeded random to deterministically place 20 tin cans
    const random = (seed) => {
        let s = seed;
        return () => {
            s = (s * 9301 + 49297) % 233280;
            return s / 233280;
        };
    };

    const orientations = [
        [0, 0, 0],
        [Math.PI / 2, 0, 0],
        [0, 0, Math.PI / 2],
        [0, 0, -Math.PI / 2],
    ];
    const colors = [
        "#9933ff",
        "#4d4dff",
        "#ffcc00",
        "#7700cc",
        "#3366ff",
        "#ffdd33",
        "#aa44ff",
        "#2244cc",
        "#ffaa00",
    ].map((c) => new THREE.Color(c));

    const cans = [];
    for (let i = 0; i < 20; i++) {
        let valid = false;
        let x, z;
        let attempts = 0;
        while (!valid && attempts < 100) {
            x = (random() - 0.5) * 520;
            z = (random() - 0.5) * 520;
            attempts++;
            // avoid central platform
            if (Math.abs(x) < 45 && z > -75 && z < 30) continue;
            // distance check against existing cans
            const minDist = 30;
            let tooClose = false;
            for (const c of cans) {
                const dx = x - c.position[0];
                const dz = z - c.position[2];
                if (Math.sqrt(dx * dx + dz * dz) < minDist) {
                    tooClose = true;
                    break;
                }
            }
            if (!tooClose) valid = true;
        }
        if (!valid) continue;
        const finalRot = orientations[Math.floor(random() * orientations.length)];
        const sideColor = colors[i % colors.length];
        cans.push({
            id: i,
            position: [x, 30, z],
            rotation: finalRot,
            color: sideColor,
        });
    }

    // Create physics bodies for all 20 tin cans
    for (const can of cans) {
        const tinCanId = `tinCan_${can.id}`;

        // Create Rapier body for the tin can
        const halfHeight = 5; // height 10 / 2
        const radius = 4;
        const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(can.position[0], can.position[1], can.position[2])
        .setLinearDamping(0.2)
        .setAngularDamping(0.0)
        .setMass(1)
        .lockRotations();
        const body = world.createRigidBody(bodyDesc);

        // Create cylinder collider matching the visual dimensions
        const colliderDesc = RAPIER.ColliderDesc.cylinder(radius, halfHeight).setFriction(0.5).setRestitution(0.5);
        const collider = world.createCollider(colliderDesc, body);

        // Store tin can state
        tinCans.set(tinCanId, {
            id: tinCanId,
            body,
            collider,
            pos: {...can.position},
            rot: can.rotation,
            vel: {x: 0, y: 0, z: 0},
            color: can.color,
            isGrounded: false,
            spawnPos: {...can.position},
        });

        debugLog(`[WORKER] TinCan initialized: ${tinCanId}`);
    }

    debugLog(`[WORKER] initialized ${cans.length} tin cans`);
}

// --- PLAYER STATE ---
const players = new Map(); // playerId -> { body, inputBuffer, lastProcessedSequenceId, ... }

// --- OBSTACLE STATE (cereal boxes from server/index.js seed(42)) ---
const obstacles = []; // { x, y, z, w, h, d }

// --- BOT SPAWNING (random arena-floor drop points) ---
// Bots drop from BOT_SPAWN_Y and fall straight to the arena floor (top y=0),
// never onto the lobby platform at y=100.
const BOT_SPAWN_Y = 30;
const BOT_SPAWN_MIN_RADIUS = 55;
const BOT_SPAWN_MAX_RADIUS = 230;
const BOT_FALL_Y = -30;

function isBotSpawnClear(x, z) {
    // Reject cereal-box footprints conservatively (boxes can be rotated; use radius)
    for (const obs of obstacles) {
        const clearance = Math.hypot(obs.w || 30, obs.d || 12) / 2 + 6;
        if (Math.hypot(x - obs.x, z - obs.z) < clearance) return false;
    }
    // Reject spawning inside another player/bot capsule
    for (const p of players.values()) {
        const pos = p.body.translation();
        if (Math.hypot(x - pos.x, z - pos.z) < 15) return false;
    }
    // Reject tin cans (physical bodies at y=30 during BATTLE)
    for (const can of tinCans.values()) {
        const pos = can.pos || can.spawnPos;
        if (pos && Math.hypot(x - pos.x, z - pos.z) < 10) return false;
    }
    return true;
}

function randomBotSpawn() {
    for (let attempt = 0; attempt < 60; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = BOT_SPAWN_MIN_RADIUS + Math.random() * (BOT_SPAWN_MAX_RADIUS - BOT_SPAWN_MIN_RADIUS);
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        if (isBotSpawnClear(x, z)) return [x, BOT_SPAWN_Y, z];
    }
    // Guaranteed-clear central zone (cereal boxes/tin cans exclude |x|<45 && -75<z<30)
    return [0, BOT_SPAWN_Y, -20];
}

function resolveBotSpawn(spawn) {
    if (Array.isArray(spawn) && spawn.length >= 3) return spawn;
    if (spawn && Number.isFinite(spawn.x) && Number.isFinite(spawn.z)) {
        return [spawn.x, Number.isFinite(spawn.y) ? spawn.y : BOT_SPAWN_Y, spawn.z];
    }
    return randomBotSpawn();
}

// --- INPUT HANDLING ---
parentPort.on("message", (msg) => {
    switch (msg.type) {
        case "addPlayer": {
            const {playerId, skin} = msg;
            debugLog(`[WORKER] addPlayer: ${playerId}, skin: ${skin}`);
            const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(0, 110, 0)
            .setLinearDamping(0.5)
            .setAdditionalMass(1.0)
            .lockRotations();
            const body = world.createRigidBody(bodyDesc);
            const colliderDesc = RAPIER.ColliderDesc.capsule(1.5, 1).setFriction(0).setRestitution(0);
            const collider = world.createCollider(colliderDesc, body);
            players.set(playerId, {
                id: playerId, // FIX: Set id property so snapshot includes it
                body,
                collider, // Store collider reference for collision detection
                inputBuffer: new Map(),
                lastProcessedSequenceId: -1,
                lastJumpTick: -1,
                prevJump: false,
                prevDashInput: false,
                jumpPhase: "none",
                jumpPhaseTick: 0,
                dashPhase: "none",
                dashPhaseTick: 0,
                camRot: 0,
                skin: skin || "egg", // Default to "egg" if not provided
                anim: {},
                jumpCount: 0, // Track jump count for double jump support
                isBot: false, // Track if this is a bot
                powerUp: null, // { category, rarity } active power-up
                username: null, // Will be set when client sends pos message
                // Collision tracking for impact resolution
                lastContactTime: 0,
                lastContactNormal: {x: 0, z: 0},
                lastContactImpulse: 0,
                // Knockback tracking - prevents input from overwriting knockback velocity
                knockbackUntil: 0,
                knockbackVel: {x: 0, z: 0},
            });
            debugLog(`[WORKER] Player added to map: ${playerId}, total players: ${players.size}`);
            break;
        }

        case "addBot": {
            const {playerId, spawn, name} = msg;
            const [sx, sy, sz] = resolveBotSpawn(spawn);
            const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(sx, sy, sz)
            .setLinearDamping(0.5)
            .setAdditionalMass(1.0)
            .lockRotations();
            const body = world.createRigidBody(bodyDesc);
            // Capsule: halfHeight=1.5, radius=1. Bottom at pos.y - 2.5.
            // Visual model center should be at capsule center (pos.y).
            // When standing on floor (y=0), capsule bottom at y=0, center at y=2.5.
            const colliderDesc = RAPIER.ColliderDesc.capsule(1.5, 1).setFriction(0).setRestitution(0);
            const collider = world.createCollider(colliderDesc, body);
            players.set(playerId, {
                id: playerId, // FIX: Set id property so snapshot includes it
                body,
                collider, // Store collider reference for collision detection
                inputBuffer: new Map(),
                lastProcessedSequenceId: -1,
                lastJumpTick: -1,
                prevJump: false,
                prevDashInput: false,
                jumpPhase: "none",
                jumpPhaseTick: 0,
                dashPhase: "none",
                dashPhaseTick: 0,
                camRot: 0,
                skin: "egg", // Default bot skin to "egg" to match player default
                anim: {},
                jumpCount: 0,
                isBot: true, // Mark as bot
                botTargetId: null, // Target player ID
                botLastDecisionTick: 0, // Last tick we made a decision
                powerUp: null, // { category, rarity } active power-up
                name: name || playerId, // Bot name for display
                // Collision tracking for impact resolution
                lastContactTime: 0,
                lastContactNormal: {x: 0, z: 0},
                lastContactImpulse: 0,
                // Knockback tracking - prevents input from overwriting knockback velocity
                knockbackUntil: 0,
                knockbackVel: {x: 0, z: 0},
            });
            debugLog(`[WORKER] Bot added: ${playerId} (${name})`);
            break;
        }

        case "teleport": {
            const {playerId, pos, force} = msg;
            const p = players.get(playerId);
            if (!p) break;
            const body = p.body;
            body.setTranslation({x: pos[0], y: pos[1], z: pos[2]}, true);
            if (force) {
                body.setLinvel({x: 0, y: 0, z: 0}, true);
                body.setAngvel({x: 0, y: 0, z: 0}, true);
                body.wakeUp();
                // Reset movement/jump/dash/knockback state so the server does not
                // keep applying a stale jump, dash, or knockback after a respawn.
                p.jumpPhase = "none";
                p.jumpPhaseTick = 0;
                p.jumpCount = 0;
                p.prevJump = false;
                p.lastJumpTick = -1;
                p.jumpRequested = false;
                p.dashPhase = "none";
                p.dashPhaseTick = 0;
                p.prevDashInput = false;
                p.lastDashTick = -1;
                p.knockbackUntil = 0;
                p.knockbackVel = {x: 0, z: 0};
                p.sliding = false;
                p.inputBuffer?.clear?.();
                p.anim = {mv: false, spr: false, dir: "for", jp: "none", sl: false};
            }
            break;
        }

        case "setUsername": {
            const {playerId, username} = msg;
            const p = players.get(playerId);
            if (p) {
                p.username = username;
                debugLog("multiplayer", "[WORKER] Set username for", playerId, ":", username);
            } else {
                debugLog("multiplayer", "[WORKER] Set username failed - player not found:", playerId);
            }
            break;
        }

        case "removePlayer": {
            const {playerId} = msg;
            const p = players.get(playerId);
            if (p) {
                world.removeRigidBody(p.body);
                players.delete(playerId);
            }
            break;
        }

        case "setObstacles": {
            const {obstacles: obsList} = msg;
            obstacles.length = 0;
            for (const o of obsList) {
                obstacles.push({
                    x: o.x,
                    y: o.y,
                    z: o.z,
                    w: o.w || 30,
                    h: o.h || 36,
                    d: o.d || 12,
                    rot: o.rot || [0, 0, 0],
                });
                // Create Rapier collider for obstacle so players collide with it
                const halfW = (o.w || 30) / 2;
                const halfH = (o.h || 36) / 2;
                const halfD = (o.d || 12) / 2;
                const boxBodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(o.x, o.y, o.z);
                const boxBody = world.createRigidBody(boxBodyDesc);
                // Apply rotation if present (convert Euler to quaternion)
                if (o.rot && (o.rot[0] !== 0 || o.rot[1] !== 0 || o.rot[2] !== 0)) {
                    // Rapier uses quaternions - create from Euler angles (yaw, pitch, roll)
                    // For Y-axis rotation (yaw), quaternion is (0, sin(yaw/2), 0, cos(yaw/2))
                    const q = new RAPIER.Quaternion();
                    q.x = 0;
                    q.y = Math.sin(o.rot[1] / 2);
                    q.z = 0;
                    q.w = Math.cos(o.rot[1] / 2);
                    const colliderDesc = RAPIER.ColliderDesc.cuboid(halfW, halfH, halfD).setRotation(q);
                    world.createCollider(colliderDesc, boxBody);
                } else {
                    world.createCollider(RAPIER.ColliderDesc.cuboid(halfW, halfH, halfD), boxBody);
                }
            }
            break;
        }

        case "addTinCan": {
            const {tinCanId, position, rotation, color, mass = 1, linearDamping = 0.2, angularDamping = 0.0} = msg;
            debugLog(`[WORKER] addTinCan: ${tinCanId}, pos: [${position[0]}, ${position[1]}, ${position[2]}]`);

            // Limit to MAX_TIN_CANS
            if (tinCans.size >= MAX_TIN_CANS) {
                // Find oldest can and remove it
                const oldestId = tinCans.keys().next().value;
                const oldestCan = tinCans.get(oldestId);
                if (oldestCan && oldestCan.body) {
                    world.removeRigidBody(oldestCan.body);
                }
                tinCans.delete(oldestId);
            }

            // Create Rapier body for the tin can
            const halfHeight = 5; // height 10 / 2
            const radius = 4;
            const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(position[0], position[1], position[2])
            .setLinearDamping(linearDamping)
            .setAngularDamping(angularDamping)
            .setMass(mass)
            .lockRotations();
            const body = world.createRigidBody(bodyDesc);

            // Create cylinder collider matching the visual dimensions
            const colliderDesc = RAPIER.ColliderDesc.cylinder(radius, halfHeight).setFriction(0.5).setRestitution(0.5);
            const collider = world.createCollider(colliderDesc, body);

            // Store tin can state
            tinCans.set(tinCanId, {
                id: tinCanId,
                body,
                collider,
                pos: {...position},
                rot: rotation,
                vel: {x: 0, y: 0, z: 0},
                color: color,
                isGrounded: false,
                spawnPos: {...position},
            });

            debugLog(`[WORKER] TinCan added to map: ${tinCanId}, total tinCans: ${tinCans.size}`);
            break;
        }

        case "initializeTinCans": {
            const {seed} = msg;
            debugLog(`[WORKER] initializeTinCans with seed ${seed}`);

            // Use seeded random to deterministically place 20 tin cans
            // Matching the placement logic in Arena.jsx
            const random = (seed) => {
                let s = seed;
                return () => {
                    s = (s * 9301 + 49297) % 233280;
                    return s / 233280;
                };
            };

            const orientations = [
                [0, 0, 0],
                [Math.PI / 2, 0, 0],
                [0, 0, Math.PI / 2],
                [0, 0, -Math.PI / 2],
            ];
            const colors = [
                "#9933ff",
                "#4d4dff",
                "#ffcc00",
                "#7700cc",
                "#3366ff",
                "#ffdd33",
                "#aa44ff",
                "#2244cc",
                "#ffaa00",
            ].map((c) => new THREE.Color(c));

            const cans = [];
            for (let i = 0; i < 20; i++) {
                let valid = false;
                let x, z;
                let attempts = 0;
                while (!valid && attempts < 100) {
                    x = (random() - 0.5) * 520;
                    z = (random() - 0.5) * 520;
                    attempts++;
                    // avoid central platform
                    if (Math.abs(x) < 45 && z > -75 && z < 30) continue;
                    // distance check against existing cans
                    const minDist = 30;
                    let tooClose = false;
                    for (const c of cans) {
                        const dx = x - c.pos[0];
                        const dz = z - c.pos[2];
                        if (Math.sqrt(dx * dx + dz * dz) < minDist) {
                            tooClose = true;
                            break;
                        }
                    }
                    if (!tooClose) valid = true;
                }
                if (!valid) continue;
                const finalRot = orientations[Math.floor(random() * orientations.length)];
                const sideColor = colors[i % colors.length];
                cans.push({
                    id: i,
                    position: [x, 30, z],
                    rotation: finalRot,
                    color: sideColor,
                });
            }

            // Create physics bodies for all 20 tin cans
            for (const can of cans) {
                const tinCanId = `tinCan_${can.id}`;

                // Create Rapier body for the tin can
                const halfHeight = 5; // height 10 / 2
                const radius = 4;
                const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
                .setTranslation(can.position[0], can.position[1], can.position[2])
                .setLinearDamping(0.2)
                .setAngularDamping(0.0)
                .setMass(1)
                .lockRotations();
                const body = world.createRigidBody(bodyDesc);

                // Create cylinder collider matching the visual dimensions
                const colliderDesc = RAPIER.ColliderDesc.cylinder(radius, halfHeight)
                .setFriction(0.5)
                .setRestitution(0.5);
                const collider = world.createCollider(colliderDesc, body);

                // Store tin can state
                tinCans.set(tinCanId, {
                    id: tinCanId,
                    body,
                    collider,
                    pos: {...can.position},
                    rot: can.rotation,
                    vel: {x: 0, y: 0, z: 0},
                    color: can.color,
                    isGrounded: false,
                    spawnPos: {...can.position},
                });

                debugLog(`[WORKER] TinCan initialized: ${tinCanId}`);
            }

            debugLog(`[WORKER] initialized ${cans.length} tin cans with seed ${seed}`);
            break;
        }

        case "setPowerUp": {
            const {playerId, powerUp} = msg;
            const p = players.get(playerId);
            if (!p) break;
            // The authority sends an expiry; fall back to the rarity duration
            // when it is missing so the worker's copy never lives forever.
            if (!powerUp) {
                p.powerUp = null;
                break;
            }
            const expiresAt = Number.isFinite(powerUp.expiresAt)
                ? powerUp.expiresAt
                : Date.now() + (POWERUP_DURATIONS[powerUp.rarity] || 120) * 1000;
            p.powerUp = {...powerUp, expiresAt};
            break;
        }

        case "input": {
            const {playerId, input, rotation, tick, sequenceId} = msg;
            const p = players.get(playerId);
            if (!p) return;

            // Sequence number validation — reject duplicates and out-of-order inputs
            if (sequenceId !== undefined) {
                if (sequenceId <= p.lastProcessedSequenceId) {
                    return; // Duplicate or out-of-order
                }
                p.lastProcessedSequenceId = sequenceId;
            }

            // Buffer input by client tick
            if (!p.inputBuffer) p.inputBuffer = new Map();
            p.inputBuffer.set(tick, {input, rotation, skin: msg.skin || p.skin});
            if (p.inputBuffer.size > 120) {
                const oldestTick = Math.min(...p.inputBuffer.keys());
                p.inputBuffer.delete(oldestTick);
            }

            // Update current input (fallback)
            p.input = {input, rotation, skin: msg.skin || p.skin};
            p.tick = tick;
            p.skin = msg.skin || p.skin;
            p.rotation = Number.isFinite(rotation) ? rotation : 0;
            break;
        }
    }
});

// --- PHYSICS SIMULATION LOOP (30Hz) ---
let serverTick = 0;
const SIMULATION_RATE = 1000 / 60; // 60Hz simulation (doubled from 30Hz)

function simulate() {
    serverTick++;

    // 1. Process Inputs & Apply Forces
    for (const p of players.values()) {
        // Expire finished power-ups before they can influence this tick.
        if (isPowerUpExpired(p.powerUp)) {
            p.powerUp = null;
        }

        // Look up input for the current server tick from buffer
        let bufferedInput = p.inputBuffer ? p.inputBuffer.get(serverTick) : null;
        if (!bufferedInput && p.inputBuffer) {
            let bestTick = -1;
            for (const tick of p.inputBuffer.keys()) {
                if (tick <= serverTick && tick > bestTick) {
                    bestTick = tick;
                }
            }
            if (bestTick >= 0) {
                bufferedInput = p.inputBuffer.get(bestTick);
            }
        }
        const inputData = bufferedInput || p.input;
        // Default to not sliding; the slide block below sets it true when active.
        p.sliding = false;

        if (inputData) {
            const {w, a, s, d, jump, walk, dash, slide} = inputData.input;
            const rotation = inputData.rotation || p.rotation || 0;

            const currentVel = p.body.linvel();
            const currentPos = p.body.translation();

            // Ground Check for Server via shared BaseGame (obstacle-aware)
            const playerIsGrounded = isGrounded(currentPos, obstacles);

            // Check if player is currently under knockback effect
            const isKnockedBack = p.knockbackUntil && serverTick < p.knockbackUntil;

            // Track jump request from client — persists until server applies impulse
            const jumpPressed = jump && !p.prevJump;
            p.prevJump = jump;
            if (jumpPressed) {
                p.jumpRequested = true;
            } else if (!jump) {
                p.jumpRequested = false;
            } else {
                p.jumpRequested = false;
            }

            // Apply Jump (set velocity matching client's jumpVelocity)
            // Allow double jump while airborne if jumpCount < maxJumps
            // Power-up jump tokens increase maxJumps (bronze=3, silver=4, gold=5, diamond=6)
            const baseMaxJumps = PLAYER_BASELINE.movement.maxJumps || 2;
            let maxJumps = baseMaxJumps;
            if (p.powerUp?.category === "jump" && p.powerUp.rarity) {
                const jumpCountEffect = POWERUP_EFFECTS?.jump?.[p.powerUp.rarity]?.jumpCount;
                if (jumpCountEffect) maxJumps = jumpCountEffect;
            }
            const canJump =
                p.jumpRequested &&
                (!p.lastJumpTick || serverTick - p.lastJumpTick > 20) &&
                (playerIsGrounded || p.jumpCount < maxJumps);

            if (canJump) {
                const jumpVel = playerIsGrounded ? getJumpVelocity() : getAirJumpVelocity();
                p.body.setLinvel({x: currentVel.x, y: jumpVel, z: currentVel.z}, true);
                p.lastJumpTick = serverTick;
                p.jumpRequested = false; // Consume the request
                p.jumpPhase = "launch";
                p.jumpPhaseTick = serverTick;
                // Update anim state for remote players
                p.anim = {...p.anim, jp: "launch"};
                // Set currentVel.y to jumpVelocity so setLinvel below preserves it
                currentVel.y = getJumpVelocity();
                // Increment jump count (grounded jump resets to 1, air jump increments)
                if (playerIsGrounded) {
                    p.jumpCount = 1;
                } else {
                    p.jumpCount++;
                }
                debugLog(`[SERVER JUMP APPLY] player=${p.id} newVelY=${currentVel.y} jumpCount=${p.jumpCount}`);
            } else if (p.jumpRequested && !playerIsGrounded && p.jumpCount >= maxJumps) {
                debugLog(
                    `[SERVER JUMP] player=${p.id} jumpRequested=true but max jumps reached (${p.jumpCount}/${maxJumps})`
                );
            } else if (p.jumpRequested && !playerIsGrounded) {
                debugLog(`[SERVER JUMP] player=${p.id} jumpRequested=true but NOT grounded, skipping`);
            } else if (p.jumpRequested && p.lastJumpTick && serverTick - p.lastJumpTick <= 10) {
                debugLog(
                    `[SERVER JUMP] player=${p.id} jumpRequested=true but cooldown active (${
                        serverTick - p.lastJumpTick
                    } ticks since last)`
                );
            }

            // Reset jump count when grounded
            if (playerIsGrounded && p.jumpPhase === "none") {
                p.jumpCount = 0;
            }

            // Track jump phase for remote animation sync
            const JUMP_LAUNCH_TICKS = 2;
            const JUMP_LAND_TICKS = 2;

            if (p.jumpPhase === "launch") {
                if (serverTick - p.jumpPhaseTick >= JUMP_LAUNCH_TICKS) {
                    if (!playerIsGrounded) {
                        p.jumpPhase = "air";
                        p.jumpPhaseTick = serverTick;
                        p.anim = {...p.anim, jp: "air"};
                    }
                }
            } else if (p.jumpPhase === "air" && playerIsGrounded) {
                p.jumpPhase = "land";
                p.jumpPhaseTick = serverTick;
                p.anim = {...p.anim, jp: "land"};
            } else if (p.jumpPhase === "land") {
                if (serverTick - p.jumpPhaseTick >= JUMP_LAND_TICKS) {
                    p.jumpPhase = "none";
                    p.anim = {...p.anim, jp: "none"};
                }
            }

            // Bot jump phase tracking (mirrors human logic but based on physics state)
            // Bots don't send jump requests; their jump is triggered by server input
            // Track based on grounded state and vertical velocity
            if (p.isBot) {
                const vel = p.body.linvel();
                const botIsGrounded = playerIsGrounded; // Already computed above

                // Reset jump count when grounded
                if (botIsGrounded && p.jumpPhase === "none") {
                    p.jumpCount = 0;
                }

                // Detect jump launch: was grounded, now moving up
                if (p.jumpPhase === "none" && !botIsGrounded && vel.y > 0.1) {
                    p.jumpPhase = "launch";
                    p.jumpPhaseTick = serverTick;
                    p.jumpCount = 1;
                }

                // Track jump phase transitions (same as human)
                if (p.jumpPhase === "launch") {
                    if (serverTick - p.jumpPhaseTick >= JUMP_LAUNCH_TICKS) {
                        if (!botIsGrounded) {
                            p.jumpPhase = "air";
                            p.jumpPhaseTick = serverTick;
                        }
                    }
                } else if (p.jumpPhase === "air" && botIsGrounded) {
                    p.jumpPhase = "land";
                    p.jumpPhaseTick = serverTick;
                } else if (p.jumpPhase === "land") {
                    if (serverTick - p.jumpPhaseTick >= JUMP_LAND_TICKS) {
                        p.jumpPhase = "none";
                    }
                }
            }

            // Dash
            const dashPressed = dash && !p.prevDashInput;
            p.prevDashInput = dash;

            if (dashPressed && playerIsGrounded && (!p.lastDashTick || serverTick - p.lastDashTick > 40)) {
                const dashSpeed = getDashSpeed();
                const rot = Number.isFinite(rotation) ? rotation : 0;
                // Match computeVelocity sign convention: vx = -sin(rot), vz = -cos(rot) for forward
                const dashVx = -Math.sin(rot) * dashSpeed;
                const dashVz = -Math.cos(rot) * dashSpeed;
                const currentVel2 = p.body.linvel();
                p.body.setLinvel({x: dashVx, y: currentVel2.y, z: dashVz}, true);
                p.lastDashTick = serverTick;
                p.dashPhase = "dash";
                p.dashPhaseTick = serverTick;
                p.anim = {...p.anim, jp: "dash"};
            }

            if (p.dashPhase === "dash" && serverTick - p.dashPhaseTick >= 2) {
                p.dashPhase = "none";
                p.anim = {...p.anim, jp: "none"};
            }

            // Apply Slide
            if (slide && playerIsGrounded) {
                const slideSpeed = getSlideSpeed();
                const rot = Number.isFinite(rotation) ? rotation : 0;
                // Match computeVelocity sign convention: vx = -sin(rot), vz = -cos(rot) for forward
                const slideVx = -Math.sin(rot) * slideSpeed;
                const slideVz = -Math.cos(rot) * slideSpeed;
                p.sliding = true;
                p.anim = {...p.anim, sl: true};

                // If not knocked back, apply slide velocity
                if (!isKnockedBack) {
                    p.body.setLinvel({x: slideVx, y: currentVel.y, z: slideVz}, true);
                }
            } else if (!slide) {
                if (p.anim?.sl) {
                    p.anim = {...p.anim, sl: false};
                }
            }

            // Apply movement velocity (only if not knocked back)
            if (!isKnockedBack) {
                // Calculate target velocity via shared BaseGame
                const speed = getSpeed(walk) * getSpeedMultiplier(p.powerUp);
                let {vx, vz} = computeVelocity({w, a, s, d}, rotation, speed);
                p.body.setLinvel({x: vx, y: currentVel.y, z: vz}, true);
            } else {
                // Under knockback - preserve knockback velocity, only allow Y (gravity/jump) to change
                const kbVel = p.knockbackVel || {x: 0, z: 0};
                p.body.setLinvel({x: kbVel.x, y: currentVel.y, z: kbVel.z}, true);
            }
        }
    }

    // 2. Step Physics
    world.step(eventQueue);

    // 2b. Handle collision events for impact resolution
    // Process collision events to detect slide impacts and apply knockback
    eventQueue.drainCollisionEvents((event) => {
        // Only process contact start events
        if (event.type !== "start") return;

        const collider1 = event.collider1();
        const collider2 = event.collider2();

        // Find which players/bots these colliders belong to
        let entity1 = null,
            entity2 = null;
        for (const [id, p] of players) {
            if (p.collider === collider1 || p.body === collider1) entity1 = {id, ...p};
            if (p.collider === collider2 || p.body === collider2) entity2 = {id, ...p};
        }
        for (const [id, can] of tinCans) {
            if (can.collider === collider1) entity1 = {id, ...can, isTinCan: true};
            if (can.collider === collider2) entity2 = {id, ...can, isTinCan: true};
        }

        // Check if this is a slide impact (one entity sliding, other not)
        if (entity1 && entity2) {
            const sliding1 = entity1.sliding === true;
            const sliding2 = entity2.sliding === true;

            // Only process if exactly one is sliding (slide impact)
            if (sliding1 !== sliding2) {
                const attacker = sliding1 ? entity1 : entity2;
                const victim = sliding1 ? entity2 : entity1;

                // Get contact normal and impulse
                const contactNormal = event.normal(); // {x, y, z}
                const impulse = event.impulse() || 1.0;

                // Only apply knockback if horizontal impact is significant
                const horizontalImpulse = Math.hypot(contactNormal.x, contactNormal.z);
                if (horizontalImpulse > 0.1) {
                    // Apply knockback to victim
                    const knockbackForce = 250 * impulse; // Base force scaled by impulse
                    const knockDir = {x: contactNormal.x, z: contactNormal.z};
                    const knockLen = Math.hypot(knockDir.x, knockDir.z);
                    if (knockLen > 0) {
                        knockDir.x /= knockLen;
                        knockDir.z /= knockLen;
                    }

                    // Apply to victim's body
                    if (victim.body && victim.body.setLinvel) {
                        const currentVel = victim.body.linvel();
                        const knockVx = knockDir.x * knockbackForce;
                        const knockVz = knockDir.z * knockbackForce;
                        victim.body.setLinvel(
                            {
                                x: knockVx,
                                y: currentVel.y + 15, // Upward pop
                                z: knockVz,
                            },
                            true
                        );
                        // Track knockback on victim so input processing doesn't overwrite it
                        // Find the actual player object in the map (not the spread copy)
                        const victimPlayer = players.get(victim.id);
                        if (victimPlayer) {
                            victimPlayer.knockbackUntil = serverTick + 10; // ~166ms at 60Hz
                            victimPlayer.knockbackVel = {x: knockVx, z: knockVz};
                        }
                    }

                    // Notify main thread for visual effects
                    const contactPoint = event.contactPoint();
                    parentPort.postMessage({
                        type: "impact",
                        attackerId: attacker.id,
                        victimId: victim.id,
                        position: [contactPoint.x, contactPoint.y, contactPoint.z],
                        normal: [contactNormal.x, contactNormal.y, contactNormal.z],
                        impulse,
                    });
                }
            }
        }
    });

    // 3. Simulate TinCans
    for (const [tinCanId, can] of tinCans) {
        const canPos = can.body.translation();
        const canVel = can.body.linvel();

        // Apply gravity if not grounded
        if (!can.isGrounded) {
            can.body.setLinearVelocity({x: canVel.x, y: canVel.y - 90.81 / 30, z: canVel.z}, true);
        }

        // Store updated position and velocity
        can.pos = {...can.pos, x: canPos.x, y: canPos.y, z: canPos.z};
        can.vel = {...can.vel, x: canVel.x, y: canVel.y, z: canVel.z};

        // Respawn tinCan if it falls below -100 (off the arena)
        if (can.pos.y < -100) {
            debugLog(`[WORKER] TinCan ${tinCanId} fell off arena (y=${can.pos.y.toFixed(1)}), respawning to spawnPos`);
            can.body.setTranslation({x: can.spawnPos.x, y: can.spawnPos.y, z: can.spawnPos.z}, true);
            can.body.setLinvel({x: 0, y: 0, z: 0}, true);
            can.pos = {...can.spawnPos};
            can.vel = {x: 0, y: 0, z: 0};
            can.isGrounded = false;
        }
    }

    // Kill bots that fell off the arena floor and tell the main thread to respawn them
    const fallenBots = [];
    for (const p of players.values()) {
        if (!p.isBot) continue;
        const pos = p.body.translation();
        if (!Number.isFinite(pos.y) || pos.y < BOT_FALL_Y) fallenBots.push(p);
    }
    for (const p of fallenBots) {
        world.removeRigidBody(p.body);
        players.delete(p.id);
        parentPort.postMessage({type: "botFell", playerId: p.id});
        debugLog(`[WORKER] Bot fell and was removed: ${p.id} (${p.name})`);
    }

    // Compute animation state for bots (physics worker is authoritative for anim)
    // This mirrors the human player anim logic but uses bot physics state
    for (const p of players.values()) {
        if (p.isBot) {
            const pos = p.body.translation();
            const vel = p.body.linvel();
            const hSpeed = Math.hypot(vel.x, vel.z);
            const playerIsGrounded = p.groundY >= 0 && Math.abs(pos.y - (p.groundY + 2.5)) < 0.5;

            // Compute bot anim from physics state (authoritative)
            const isMoving = hSpeed > 0.1 && playerIsGrounded;
            const isSprinting = hSpeed > 5; // Arbitrary threshold for sprint
            const moveDir = "for"; // Bots always move forward in their local space

            p.anim = {
                mv: isMoving,
                spr: isSprinting,
                dir: moveDir,
                jp: p.jumpPhase || "none",
                sl: !!p.sliding,
            };
        }
    }

    // 3. Build snapshot — ALWAYS broadcast all players (heartbeat) so clients
    // never run out of snapshot data and freeze
    const playerList = [];
    for (const p of players.values()) {
        const pos = p.body.translation();
        const vel = p.body.linvel();
        const rot = Number.isFinite(p.rotation) ? p.rotation : 0; // Use single rotation field
        const groundY = getGroundY(pos, obstacles);

        const playerData = {
            id: p.id,
            pos: [
                Number.isFinite(pos.x) ? pos.x : 0,
                Number.isFinite(pos.y) ? pos.y : 0,
                Number.isFinite(pos.z) ? pos.z : 0,
            ],
            vel: [
                Number.isFinite(vel.x) ? vel.x : 0,
                Number.isFinite(vel.y) ? vel.y : 0,
                Number.isFinite(vel.z) ? vel.z : 0,
            ],
            rot: Number.isFinite(rot) ? rot : 0,
            skin: p.skin,
            anim: p.anim,
            tick: p.tick,
            lastProcessedSeq: p.lastProcessedSequenceId,
            groundY: Number.isFinite(groundY) ? groundY : -1,
            sliding: !!p.sliding,
            powerUp: normalizePowerUp(p.powerUp),
            name: p.name, // Bot name for display
            username: p.username, // Human player username for display
        };

        playerList.push(playerData);
    }

    // Include tinCans in snapshot
    const tinCanList = [];
    for (const [, can] of tinCans) {
        tinCanList.push({
            id: can.id,
            pos: [
                Number.isFinite(can.pos.x) ? can.pos.x : 0,
                Number.isFinite(can.pos.y) ? can.pos.y : 0,
                Number.isFinite(can.pos.z) ? can.pos.z : 0,
            ],
            vel: [
                Number.isFinite(can.vel.x) ? can.vel.x : 0,
                Number.isFinite(can.vel.y) ? can.vel.y : 0,
                Number.isFinite(can.vel.z) ? can.vel.z : 0,
            ],
            rot: can.rot,
            color: can.color,
        });
    }

    // Send snapshot to main thread at 30Hz (every tick)
    // X, Y, Z all update together — no decoupled Y throttle
    parentPort.postMessage({type: "snapshot", players: playerList, obstacles, tinCans: tinCanList, serverTick});
    //debugLog(`[WORKER] Snapshot sent: ${playerList.length} players, ${tinCanList.length} tinCans, tick=${serverTick}`);
}

// Start simulation loop
globalThis.setInterval(simulate, SIMULATION_RATE);
