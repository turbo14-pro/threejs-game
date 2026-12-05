/**
 * WS Binary Server — Phase B: WebSocket Binary Migration
 * Replaces Geckos.io WebRTC teleport-sync with WS binary AUTH+PRED+INTERP.
 * Runs physics in worker_thread at 30Hz, broadcasts snapshots at 20Hz.
 *
 * Protocol: ws + msgpackr binary encoding
 * Port: 9208 (WSS via Nginx on 443 in production)
 */
import {WebSocketServer} from "ws";
import {Worker} from "worker_threads";
import path from "path";
import {fileURLToPath} from "url";
import {encode, decode} from "msgpackr";
import * as THREE from "three";
import {PLAYER_BASELINE} from "../src/utils/baseGame.js";
import {debugLog} from "../src/utils/debugLog.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// --- PHYSICS WORKER (30Hz) ---
const worker = new Worker(path.join(__dirname, "physics-worker.mjs"), {
    workerData: {PLAYER_BASELINE},
});

// --- WEBSOCKET SERVER ---
const wss = new WebSocketServer({port: 9208});
const clients = new Map(); // ws -> { id, playerId, lastSeen, sequenceTracker, skin }
let nextClientId = 0;

// Entity culling: interest radius (units) — only send players within this distance
const INTEREST_RADIUS = 200;

// Change detection: per-viewer last-sent state hash
const viewerState = new Map(); // ws -> { lastHash, lastPlayers, lastYByPlayer }

// Per-viewer/player last-sent Y for culling re-entry interpolation
const viewerLastY = new Map(); // ws -> Map<playerId, lastY>

// Track player positions for bot AI (updated from snapshots)
const playerPositions = new Map(); // playerId -> { x, y, z }

function hashState(players) {
    // Simple deterministic hash of player state for change detection
    // Includes vel and groundY so small Y changes are detected earlier
    const sorted = [...players].sort((a, b) => (a.id || "").localeCompare(b.id || ""));
    let str = "";
    for (const p of sorted) {
        str += `${p.id}:${p.pos?.[0]?.toFixed(3)},${p.pos?.[1]?.toFixed(3)},${p.pos?.[2]?.toFixed(
            3
        )}:${p.vel?.[0]?.toFixed(3)},${p.vel?.[1]?.toFixed(3)},${p.vel?.[2]?.toFixed(3)}:${p.rot}:${p.groundY}:${
            p.skin
        }:${JSON.stringify(p.anim)}|`;
    }
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    }
    return hash;
}

// --- WORKER MESSAGE HANDLER ---
worker.on("message", (msg) => {
    switch (msg.type) {
        case "snapshot": {
            const {players: playerList, obstacles, serverTick, tinCans} = msg;

            // Track all positions for bot AI
            for (const p of playerList) {
                if (p.pos && p.pos.length === 3) {
                    playerPositions.set(p.id, {x: p.pos[0], y: p.pos[1], z: p.pos[2]});
                    // Update bot positions from snapshot
                    if (p.id && p.id.startsWith("bot-")) {
                        const bot = bots.get(p.id);
                        if (bot) bot.pos = {x: p.pos[0], y: p.pos[1], z: p.pos[2]};
                    }
                }
            }

            for (const [ws, client] of clients) {
                if (ws.readyState === WebSocket.OPEN) {
                    const viewer = playerList.find((p) => p.id === client.playerId);
                    // Filter out the viewer and cull players outside interest radius
                    const filtered = playerList.filter((p) => {
                        if (p.id === client.playerId) return false;
                        if (!viewer) return true; // No viewer position — send all
                        const dx = p.pos[0] - viewer.pos[0];
                        const dz = p.pos[2] - viewer.pos[2];
                        return Math.sqrt(dx * dx + dz * dz) <= INTEREST_RADIUS;
                    });

                    // Track last Y per viewer per player for culling re-entry interpolation
                    const lastYMap = viewerLastY.get(ws) || new Map();
                    const interpolated = filtered.map((p) => {
                        const lastY = lastYMap.get(p.id);
                        let y = p.pos[1];
                        if (lastY !== undefined) {
                            // Interpolate Y on re-entry instead of snapping
                            y = lastY + (p.pos[1] - lastY) * 0.25; // 25% lerp per frame
                        }
                        lastYMap.set(p.id, y);
                        return {...p, pos: [p.pos[0], y, p.pos[2]]};
                    });
                    viewerLastY.set(ws, lastYMap);

                    // Change detection: only send if state hash changed for this viewer
                    const currentHash = hashState(interpolated);
                    const prev = viewerState.get(ws);
                    if (prev && prev.hash === currentHash) continue; // No change — skip

                    viewerState.set(ws, {hash: currentHash, players: interpolated});

                    if (interpolated.length > 0) {
                        const viewerPayload = {
                            type: "snapshot",
                            p: interpolated,
                            o: obstacles,
                            t: serverTick,
                            tc: tinCans,
                        };
                        ws.send(encode(viewerPayload), {binary: true});
                    }
                }
            }
            break;
        }
        default:
            debugLog(`[WS SERVER] Unknown worker message type: ${msg.type}`);
    }
});

worker.on("error", (err) => {
    debugLog(`[WS SERVER] Worker error: ${err.message}`);
});

worker.on("exit", (code) => {
    debugLog(`[WS SERVER] Worker exited with code ${code}`);
});

// --- CLIENT CONNECTION HANDLER ---
wss.on("connection", (ws) => {
    const clientId = nextClientId++;
    const playerId = `ws-${clientId}`;
    clients.set(ws, {
        id: clientId,
        playerId,
        lastSeen: Date.now(),
        sequenceTracker: 0,
        skin: "egg", // Default skin is "egg" (first in registry)
    });

    debugLog(`[WS SERVER] Client connected: ${playerId}`);

    // Send welcome message with playerId so client can tag inputs
    ws.send(encode({type: "welcome", playerId}), {binary: true});

    // Tell worker to create a physics body for this player with default skin
    worker.postMessage({
        type: "addPlayer",
        playerId,
        skin: "egg",
    });

    ws.on("message", (data) => {
        const client = clients.get(ws);
        if (!client) return;
        client.lastSeen = Date.now();

        try {
            const msg = decode(new Uint8Array(data));

            switch (msg.type) {
                case "input": {
                    // Sequence number validation
                    const sequenceId = msg.sequenceId !== undefined ? msg.sequenceId : client.sequenceTracker++;
                    if (sequenceId <= client.sequenceTracker) {
                        return; // Duplicate or out-of-order
                    }
                    client.sequenceTracker = sequenceId;

                    // Update client's skin if provided
                    if (msg.skin) {
                        client.skin = msg.skin;
                    }

                    // Forward input to worker with client's current skin
                    worker.postMessage({
                        type: "input",
                        playerId,
                        input: msg.input,
                        camRot: msg.camRot,
                        facingRot: msg.facingRot,
                        tick: msg.tick,
                        sequenceId,
                        skin: client.skin,
                    });
                    break;
                }

                case "pos": {
                    // Legacy position handler (teleport) - also used for initial skin on connect
                    if (msg.skin) {
                        client.skin = msg.skin;
                    }
                    if (msg.pos && msg.force) {
                        worker.postMessage({
                            type: "teleport",
                            playerId,
                            pos: msg.pos,
                            force: true,
                        });
                    }
                    break;
                }

                case "addBot": {
                    // Forward addBot to physics worker
                    worker.postMessage({
                        type: "addBot",
                        playerId: msg.playerId || `bot-${Date.now()}`,
                    });
                    break;
                }

                case "addTinCan": {
                    // Forward addTinCan to physics worker
                    worker.postMessage({
                        type: "addTinCan",
                        tinCanId: msg.tinCanId,
                        position: msg.position,
                        rotation: msg.rotation,
                        color: msg.color,
                        mass: msg.mass,
                        linearDamping: msg.linearDamping,
                        angularDamping: msg.angularDamping,
                    });
                    break;
                }

                case "sendTinCanSetup": {
                    // Server receives signal to spawn TinCans deterministically
                    // with seed 43 (matching Arena.jsx)
                    if (msg.seed === 43 && !tinCansInitialized) {
                        tinCansInitialized = true;
                        worker.postMessage({
                            type: "initializeTinCans",
                            seed: 43,
                        });
                    }
                    break;
                }

                // --- MATCHPHASE & TIMER BROADCAST HANDLER ---
                case "setMatchPhase": {
                    const {phase, timer} = msg;
                    matchPhase = phase;
                    timerRemaining = timer ?? matchPhase === "BATTLE" ? BATTLE_DURATION : LOBBY_DURATION;

                    // Broadcast phase change to all clients
                    const phaseMsg = {type: "phase_change", phase, timer: timerRemaining};

                    // Handle phase transitions - initialize/reset tinCans
                    if (matchPhase === "BATTLE") {
                        // Initialize tinCans with new deterministic seed on battle start
                        tinCanSeed = Math.floor(Math.random() * 10000) + 1;
                        worker.postMessage({
                            type: "initializeTinCans",
                            seed: tinCanSeed,
                        });
                    } else if (matchPhase === "LOBBY") {
                        // Reset for next battle - tinCans will be re-initialized
                        tinCansInitialized = false;
                    }
                    const phasePayload = encode(phaseMsg);
                    for (const ws of wss.clients) {
                        if (ws.readyState === WebSocket.OPEN) {
                            ws.send(phasePayload, {binary: true});
                        }
                    }

                    // Handle phase transitions
                    if (matchPhase === "BATTLE") {
                        // Initialize tinCans with new seed on battle start
                        if (!tinCansInitialized) {
                            tinCanSeed = Math.floor(Math.random() * 10000) + 1;
                            tinCansInitialized = true;
                            worker.postMessage({
                                type: "initializeTinCans",
                                seed: tinCanSeed,
                            });
                        }
                    } else if (matchPhase === "LOBBY") {
                        // TinCans will respawn on next BATTLE phase with new seed
                        tinCansInitialized = false;
                    }
                    break;
                }

                case "timer_tick": {
                    timerRemaining = msg.remaining;
                    // Check if timer reached 0 for phase transition
                    if (timerRemaining <= 0) {
                        if (matchPhase === "BATTLE") {
                            matchPhase = "LOBBY";
                            timerRemaining = LOBBY_DURATION;
                        } else {
                            matchPhase = "BATTLE";
                            timerRemaining = BATTLE_DURATION;
                            // Initialize tinCans with new seed for next battle
                            if (!tinCansInitialized) {
                                tinCanSeed = Math.floor(Math.random() * 10000) + 1;
                                tinCansInitialized = true;
                                worker.postMessage({
                                    type: "initializeTinCans",
                                    seed: tinCanSeed,
                                });
                            }
                        }
                        // Broadcast the phase transition
                        const phaseMsg = {type: "phase_change", phase: matchPhase, timer: timerRemaining};
                        const phasePayload = encode(phaseMsg);
                        for (const ws of wss.clients) {
                            if (ws.readyState === WebSocket.OPEN) {
                                ws.send(phasePayload, {binary: true});
                            }
                        }
                    }
                    break;
                }

                case "ping": {
                    ws.send(encode({type: "pong", t: msg.t}), {binary: true});
                    break;
                }
            }
        } catch (e) {
            debugLog(`[WS SERVER] Message parse error: ${e.message}`);
        }
    });

    ws.on("close", () => {
        const client = clients.get(ws);
        if (client) {
            worker.postMessage({type: "removePlayer", playerId});
            clients.delete(ws);
        }
        debugLog(`[WS SERVER] Client disconnected: ${playerId}`);
    });

    ws.on("error", (err) => {
        debugLog(`[WS SERVER] Client error: ${err.message}`);
    });
});

// --- OBSTACLE STATE (cereal boxes from seed(42), matching Arena.jsx) ---
const seededRandom = (seed) => {
    let s = seed;
    return () => {
        s = (s * 9301 + 49297) % 233280;
        return s / 233280;
    };
};

const random = seededRandom(42);
const orientations = [
    [0, 0, 0],
    [Math.PI / 2, 0, 0],
    [0, 0, Math.PI / 2],
    [-Math.PI / 2, 0, 0],
    [0, 0, -Math.PI / 2],
];
const boxSize = {x: 30, y: 36, z: 12};
const cerealBoxExtent = {x: 15, y: 18, z: 6};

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

const obstacles = [];
for (let i = 0; i < 20; i++) {
    let valid = false;
    let x, z;
    let attempts = 0;
    while (!valid && attempts < 100) {
        x = (random() - 0.5) * 520;
        z = (random() - 0.5) * 520;
        attempts++;
        if (Math.abs(x) < 45 && z > -75 && z < 30) continue;
        let intersects = false;
        for (const b of obstacles) {
            const dx = x - b.x;
            const dz = z - b.z;
            if (Math.sqrt(dx * dx + dz * dz) < 42) {
                intersects = true;
                break;
            }
        }
        if (!intersects) valid = true;
    }
    if (!valid) continue;

    const baseRot = orientations[Math.floor(random() * orientations.length)];
    const spin = Math.floor(random() * 4) * (Math.PI / 2);
    const finalRot = [baseRot[0], baseRot[1] + spin, baseRot[2]];
    const yOffset = getAdjustmentY(cerealBoxExtent, finalRot);

    obstacles.push({x, y: yOffset, z, rot: finalRot, w: boxSize.x, h: boxSize.y, d: boxSize.z});
}

// Send obstacles to physics worker for ground check and broadcast
worker.postMessage({
    type: "setObstacles",
    obstacles,
});

debugLog(`[WS SERVER] ${obstacles.length} obstacles created and sent to worker`);

// --- BOT STATE ---
const bots = new Map();
const BOT_COUNT = 3;
const BOT_UPDATE_INTERVAL = 3;

// --- BOT INITIALIZATION ---
for (let i = 0; i < BOT_COUNT; i++) {
    const botId = `bot-${i}`;
    worker.postMessage({
        type: "addBot",
        playerId: botId,
    });
    bots.set(botId, {
        id: botId,
        bodyId: botId,
        lastSeen: Date.now(),
        skin: "egg", // Default bot skin to "egg" to match player default
        anim: {},
        camRot: 0,
        targetId: null,
        lastDecisionTick: 0,
    });
    debugLog(`[WS SERVER] Bot created: ${botId}`);
}

// --- BOT AI LOOP (10Hz) ---
let botTick = 0;
setInterval(() => {
    botTick++;
    if (botTick % BOT_UPDATE_INTERVAL !== 0) return;

    // Table bounds (matches Arena.jsx: 600×600 box at [0,-1,0], surface spans ±290)
    const TABLE_MIN = -270;
    const TABLE_MAX = 270;
    const TABLE_MARGIN = 25;

    // Simple heuristic: bots move toward nearest player
    for (const [botId, bot] of bots) {
        // Find nearest human player position (exclude bots)
        let nearestPlayer = null;
        let nearestDist = Infinity;

        for (const [pid, pos] of playerPositions) {
            if (!pid || pid.startsWith("bot-")) continue; // skip bots
            if (!bot.pos) continue;
            const dx = pos.x - bot.pos.x;
            const dz = pos.z - bot.pos.z;
            const dist = Math.sqrt(dx * dx + dz * dz);
            if (dist < nearestDist) {
                nearestDist = dist;
                nearestPlayer = pos;
            }
        }

        let camRot = bot.camRot || 0;
        let input = {w: true, a: false, s: false, d: false, jump: false, walk: false, dash: false, slide: false};

        if (nearestPlayer && bot.pos) {
            const dx = nearestPlayer.x - bot.pos.x;
            const dz = nearestPlayer.z - bot.pos.z;
            const targetRot = Math.atan2(dx, dz);
            // Smoothly rotate toward target
            let diff = targetRot - camRot;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            camRot += diff * 0.1; // 10% turn per tick

            // --- TABLE EDGE AVOIDANCE: steer away from table edges so bots don't
            // walk off while chasing a player. Blend with target-seeking.
            let avoidX = 0;
            let avoidZ = 0;
            let avoidStrength = 0;
            const dLeft = bot.pos.x - TABLE_MIN;
            if (dLeft < TABLE_MARGIN) {
                const s = 1 - dLeft / TABLE_MARGIN;
                avoidX += s;
                avoidStrength = Math.max(avoidStrength, s);
            }
            const dRight = TABLE_MAX - bot.pos.x;
            if (dRight < TABLE_MARGIN) {
                const s = 1 - dRight / TABLE_MARGIN;
                avoidX -= s;
                avoidStrength = Math.max(avoidStrength, s);
            }
            const dFront = bot.pos.z - TABLE_MIN;
            if (dFront < TABLE_MARGIN) {
                const s = 1 - dFront / TABLE_MARGIN;
                avoidZ += s;
                avoidStrength = Math.max(avoidStrength, s);
            }
            const dBack = TABLE_MAX - bot.pos.z;
            if (dBack < TABLE_MARGIN) {
                const s = 1 - dBack / TABLE_MARGIN;
                avoidZ -= s;
                avoidStrength = Math.max(avoidStrength, s);
            }

            // Move forward toward target, blended with edge avoidance
            const moveX = Math.sin(targetRot) + avoidX * avoidStrength;
            const moveZ = Math.cos(targetRot) + avoidZ * avoidStrength;
            const moveLen = Math.hypot(moveX, moveZ);
            const normX = moveX / moveLen;
            const normZ = moveZ / moveLen;

            // Recompute rotation toward the blended direction
            const blendedRot = Math.atan2(normX, normZ);
            diff = blendedRot - camRot;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            camRot += diff * 0.1;

            input = {w: true, a: false, s: false, d: false, jump: false, walk: false, dash: false, slide: false};
            // Jump if close to target
            if (nearestDist < 15) input.jump = true;
        } else {
            // No player visible — still apply edge avoidance so idle bots don't drift off
            if (bot.pos) {
                let avoidX = 0;
                let avoidZ = 0;
                let avoidStrength = 0;
                const dLeft = bot.pos.x - TABLE_MIN;
                if (dLeft < TABLE_MARGIN) {
                    const s = 1 - dLeft / TABLE_MARGIN;
                    avoidX += s;
                    avoidStrength = Math.max(avoidStrength, s);
                }
                const dRight = TABLE_MAX - bot.pos.x;
                if (dRight < TABLE_MARGIN) {
                    const s = 1 - dRight / TABLE_MARGIN;
                    avoidX -= s;
                    avoidStrength = Math.max(avoidStrength, s);
                }
                const dFront = bot.pos.z - TABLE_MIN;
                if (dFront < TABLE_MARGIN) {
                    const s = 1 - dFront / TABLE_MARGIN;
                    avoidZ += s;
                    avoidStrength = Math.max(avoidStrength, s);
                }
                const dBack = TABLE_MAX - bot.pos.z;
                if (dBack < TABLE_MARGIN) {
                    const s = 1 - dBack / TABLE_MARGIN;
                    avoidZ -= s;
                    avoidStrength = Math.max(avoidStrength, s);
                }
                if (avoidStrength > 0) {
                    const len = Math.hypot(avoidX, avoidZ);
                    const targetRot = Math.atan2(avoidX / len, avoidZ / len);
                    let diff = targetRot - camRot;
                    while (diff > Math.PI) diff -= Math.PI * 2;
                    while (diff < -Math.PI) diff += Math.PI * 2;
                    camRot += diff * 0.1;
                }
            }
        }

        bot.camRot = camRot;

        worker.postMessage({
            type: "input",
            playerId: botId,
            input,
            camRot,
            tick: botTick,
            skin: bot.skin || "egg",
        });
    }
}, 100);

wss.on("listening", () => {
    debugLog("[WS SERVER] WebSocket binary server listening on port 9208");
});

console.log("[WS Server] WebSocket Binary Auth Server is listening on port 9208");
