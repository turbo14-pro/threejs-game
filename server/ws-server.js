/**
 * WS Binary Server â€” Phase B: WebSocket Binary Migration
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
import {computeBotSteering} from "./botSteering.js";
import {pickRandomBotNames, getSkinForBotName, getTraitMultipliersForName} from "../src/components/Player/botRoster.js";
import {createBotMind, decideBotAction} from "./botBrain.js";
import {startSpawnLoop, handleCollection, getActivePowerUps, isWithinCollectionDistance} from "./powerUpManager.js";
import {resolvePowerUpExpiresAt} from "./powerUpEffects.js";
import {BOT_AI_RATE_HZ, BOT_DECISION_TICK_INTERVAL, BOT_RECONCILIATION_HISTORY} from "./config/botConfig.js";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load animation config from JSON (shared with client and physics worker)
const animConfigPath = path.join(__dirname, "..", "public", "skins", "animations.json");
let animConfig = null;
try {
    const animConfigData = fs.readFileSync(animConfigPath, "utf-8");
    animConfig = JSON.parse(animConfigData).Melee;
    debugLog(`[WS SERVER] Loaded animConfig from ${animConfigPath}`);
} catch (err) {
    debugLog(`[WS SERVER] Failed to load animConfig: ${err.message}`);
}

// --- PHYSICS WORKER (30Hz) ---
const worker = new Worker(path.join(__dirname, "physics-worker.mjs"), {
    workerData: {PLAYER_BASELINE, animConfig},
});

// --- WEBSOCKET SERVER ---
const wss = new WebSocketServer({port: 9208});

// Fail fast and loud when the port is taken. Without this, a stale server keeps
// holding 9208 and the browser stays connected to old code (frozen bots) while
// this process dies with a cryptic unhandled EADDRINUSE.
wss.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
        console.error(
            "[WS Server] FATAL: port 9208 is already in use â€” another server (likely stale) is running. " +
                "Stop it before starting a new one, or your browser may be stuck on the old server."
        );
    } else {
        console.error("[WS Server] FATAL: WebSocket server error:", err.message);
    }
    process.exit(1);
});

const clients = new Map(); // ws -> { id, playerId, lastSeen, sequenceTracker, skin }
let nextClientId = 0;

// Encode once and fan out to every open socket.
function broadcastToClients(payload) {
    const encoded = encode(payload);
    for (const ws of wss.clients) {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(encoded, {binary: true});
        }
    }
}

// Entity culling: interest radius (units) â€” only send players within this distance
const INTEREST_RADIUS = 200; // bots always visible

// Change detection: per-viewer last-sent state hash
const viewerState = new Map(); // ws -> { lastHash, lastPlayers, lastYByPlayer }

// Per-viewer/player last-sent Y for culling re-entry interpolation
const viewerLastY = new Map(); // ws -> Map<playerId, lastY>

// Track player positions for bot AI (updated from snapshots)
const playerPositions = new Map(); // playerId -> { x, y, z, vx, vz, sliding }

// Timestamp (ms) until which a player counts as sliding, for near-miss detection.
const playerSlideUntil = new Map(); // playerId -> ms timestamp

// --- BOT STATE ---
// Declared before the worker message handler so `botFell` can access them.
const bots = new Map();
const BOT_COUNT = 3;
// Cosine of the half-angle of the bot's power-up view cone (~60Â° either side).
const BOT_POWERUP_CONE_COS = 0.5;
let nextBotIndex = 0;

// Deterministic seed for bot name generation - shared with client via match state
// This ensures server and client generate identical name sequences
let botNameSeed = 0;

// World obstacles from the worker snapshot, used by evade/breakLos + waypoints.
let worldObstacles = [];

// Authoritative serverTick from physics worker (for bot AI timebase unification)
let currentServerTick = 0;

// Match phase & timer state
let matchPhase = "LOBBY";
let timerRemaining = 30; // LOBBY_DURATION
let tinCansInitialized = false;
let tinCanSeed = 43;
const BATTLE_DURATION = 300; // 5 minutes
const LOBBY_DURATION = 30; // 30 seconds

// Snapshot payload optimization: track previous snapshot per bot for delta compression
const previousBotSnapshots = new Map(); // botId -> {pos, rot, anim, vel, tick}

// Quantization constants
const POS_QUANTIZATION = 0.01; // 0.01 precision for position
const ROT_QUANTIZATION = Math.PI / 180; // 1 degree precision for rotation

function quantizePosition(pos) {
    return [
        Math.round(pos[0] / POS_QUANTIZATION) * POS_QUANTIZATION,
        Math.round(pos[1] / POS_QUANTIZATION) * POS_QUANTIZATION,
        Math.round(pos[2] / POS_QUANTIZATION) * POS_QUANTIZATION,
    ];
}

function quantizeRotation(rot) {
    return Math.round(rot / ROT_QUANTIZATION) * ROT_QUANTIZATION;
}

function computeDeltaSnapshot(botId, currentSnapshot) {
    const prev = previousBotSnapshots.get(botId);
    if (!prev) {
        // First snapshot - send full state
        previousBotSnapshots.set(botId, {...currentSnapshot});
        return {...currentSnapshot, full: true};
    }

    // Compute delta - only include changed fields
    const delta = {id: currentSnapshot.id, tick: currentSnapshot.tick};
    let hasChanges = false;

    // Check position
    const prevPos = prev.pos || [0, 0, 0];
    const currPos = currentSnapshot.pos || [0, 0, 0];
    if (
        Math.abs(currPos[0] - prevPos[0]) > POS_QUANTIZATION ||
        Math.abs(currPos[1] - prevPos[1]) > POS_QUANTIZATION ||
        Math.abs(currPos[2] - prevPos[2]) > POS_QUANTIZATION
    ) {
        delta.pos = quantizePosition(currPos);
        hasChanges = true;
    }

    // Check rotation
    const prevRot = prev.rot || 0;
    const currRot = currentSnapshot.rot || 0;
    if (Math.abs(currRot - prevRot) > ROT_QUANTIZATION) {
        delta.rot = quantizeRotation(currRot);
        hasChanges = true;
    }

    // Check animation
    const prevAnim = prev.anim || {};
    const currAnim = currentSnapshot.anim || {};
    if (JSON.stringify(prevAnim) !== JSON.stringify(currAnim)) {
        delta.anim = currAnim;
        hasChanges = true;
    }

    // Check velocity - ALWAYS include for bots (critical for client interpolation/extrapolation)
    const prevVel = prev.vel || [0, 0, 0];
    const currVel = currentSnapshot.vel || [0, 0, 0];
    delta.vel = currVel; // Always include velocity for bots
    hasChanges = true;

    // Check other fields
    if (currentSnapshot.groundY !== prev.groundY) {
        delta.groundY = currentSnapshot.groundY;
        hasChanges = true;
    }
    if (currentSnapshot.sliding !== prev.sliding) {
        delta.sliding = currentSnapshot.sliding;
        hasChanges = true;
    }
    if (currentSnapshot.powerUp !== prev.powerUp) {
        delta.powerUp = currentSnapshot.powerUp;
        hasChanges = true;
    }

    if (!hasChanges) {
        return null; // No changes, skip sending
    }

    // Update previous snapshot
    previousBotSnapshots.set(botId, {...currentSnapshot});
    return delta;
}

// TEMP BOT AI DIAGNOSTIC â€” mode summary at most once per second.
let lastBotModeLogAt = 0;

// Bot reconciliation: track sent inputs per bot for acknowledgment
const botSentInputs = new Map(); // botId -> Map<sequenceId, {input, rotation, tick}>
let botSequenceId = 0; // Monotonic sequence ID for bot inputs

function spawnBot(slot = null, name = null) {
    // If slot not provided, use nextBotIndex (for initial spawn)
    // If slot provided, reuse that slot (for respawn)
    const useSlot = slot !== null ? slot : nextBotIndex++;
    const botId = `bot-${useSlot}`;

    // Use provided name (for respawn persistence), or generate deterministically
    let botName;
    if (name !== null) {
        botName = name;
    } else {
        // Generate names using deterministic seed (matches client buildBotRoster)
        const botNames = pickRandomBotNames(BOT_COUNT, botNameSeed);
        botName = botNames[useSlot % BOT_COUNT];
    }

    worker.postMessage({type: "addBot", playerId: botId, name});
    bots.set(botId, {
        id: botId,
        bodyId: botId,
        name,
        mind: createBotMind({name}),
        lastSeen: Date.now(),
        skin: getSkinForBotName(botName),
        anim: {},
        camRot: 0,
        targetId: null,
        lastDecisionTick: 0,
        // Reaction inputs fed to the brain.
        lastHitAt: 0,
        lastAttackerId: null,
        lastHitPos: null,
        lastNearMissAt: 0,
        nearMissBy: null,
        lastDist: Infinity,
        lastDistAt: 0,
        playerRetreating: false,
        // Position will be set when first snapshot arrives from physics worker
        pos: null,
        positionInitialized: false,
    });
    debugLog(`[WS SERVER] Bot created: ${botId} (${name})`);
    //debugLog("bot", "[BOT SPAWN] %s added to bots map, bots.size=%d", botId, bots.size);
    return botId;
}

function hashState(players, activePowerUps = [], selfPowerUp = null) {
    // Simple deterministic hash of player state for change detection
    // Includes vel and groundY so small Y changes are detected earlier, plus
    // the global power-up set and the viewer's own active power-up so those
    // updates are delivered even when no players are nearby.
    const sorted = [...players].sort((a, b) => (a.id || "").localeCompare(b.id || ""));
    let str = "";
    for (const p of sorted) {
        str += `${p.id}:${p.pos?.[0]?.toFixed(3)},${p.pos?.[1]?.toFixed(3)},${p.pos?.[2]?.toFixed(
            3
        )}:${p.vel?.[0]?.toFixed(3)},${p.vel?.[1]?.toFixed(3)},${p.vel?.[2]?.toFixed(3)}:${p.rot}:${p.groundY}:${
            p.skin
        }:${p.username || ""}:${JSON.stringify(p.anim)}|`;
    }
    str += `pu:${JSON.stringify(activePowerUps)}:sp:${JSON.stringify(selfPowerUp)}`;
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

            // Capture authoritative serverTick from physics worker for bot AI timebase unification
            currentServerTick = serverTick;

            // Cache obstacles for bot evade/waypoint decisions.
            if (Array.isArray(obstacles)) worldObstacles = obstacles;

            // Track all positions for bot AI
            for (const p of playerList) {
                // Robust position extraction - handle both array [x,y,z] and object {x,y,z}
                let pos = {x: 0, y: 0, z: 0};
                if (Array.isArray(p.pos) && p.pos.length >= 3) {
                    pos = {x: p.pos[0], y: p.pos[1], z: p.pos[2]};
                } else if (p.pos && typeof p.pos === "object") {
                    pos = {x: p.pos.x ?? 0, y: p.pos.y ?? 0, z: p.pos.z ?? 0};
                }

                playerPositions.set(p.id, {
                    x: pos.x,
                    y: pos.y,
                    z: pos.z,
                    vx: p.vel?.[0] ?? 0,
                    vz: p.vel?.[2] ?? 0,
                    sliding: !!p.sliding,
                });
                // A sliding player leaves a short near-miss window open.
                if (p.sliding) playerSlideUntil.set(p.id, Date.now() + 350);
                // Update bot positions from snapshot
                if (p.id && p.id.startsWith("bot-")) {
                    const bot = bots.get(p.id);
                    if (bot) {
                        bot.pos = pos;
                        // Update physics state for jump decision making
                        bot.grounded = p.groundY >= 0 && Math.abs(pos.y - (p.groundY + 2.5)) < 0.5;
                        bot.velocity = {x: p.vel?.[0] ?? 0, y: p.vel?.[1] ?? 0, z: p.vel?.[2] ?? 0};
                        // Sync jump phase from physics worker (authoritative)
                        if (p.anim?.jp) {
                            bot.mind.jumpPhase = p.anim.jp;
                        }
                        if (typeof p.anim?.jumpCount === "number") {
                            bot.mind.jumpCount = p.anim.jumpCount;
                        }
                        if (!bot.positionInitialized) {
                            bot.positionInitialized = true;
                            botsPositionInitialized++;
                            debugLog(
                                "bot",
                                "[BOT POS INIT] %s (%s) initialized at pos=(%.1f, %.1f, %.1f) (initialized: %d/%d)",
                                p.id,
                                bot.name,
                                pos.x,
                                pos.y,
                                pos.z,
                                botsPositionInitialized,
                                BOT_COUNT
                            );
                        } else {
                            debugLog("bot", "[BOT POS UPDATE] ", p.id, bot.name, pos.x, pos.y, pos.z);
                        }
                    } else {
                        debugLog("bot", "[BOT POS UPDATE] %s NOT FOUND in bots map", p.id);
                    }
                }
            }

            const activePowerUps = getActivePowerUps();

            for (const [ws, client] of clients) {
                if (ws.readyState !== WebSocket.OPEN) continue;

                const viewer = playerList.find((p) => p.id === client.playerId);
                const selfPowerUp = viewer?.powerUp ?? null;

                // Filter out the viewer and cull players outside interest radius
                const filtered = playerList.filter((p) => {
                    if (p.id === client.playerId) return false;
                    if (!viewer) return true;
                    // bots are always visible - exclude from culling
                    if (p.id && p.id.startsWith("bot-")) return true; // No viewer position â€” send all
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

                // Change detection covers players, the global power-up set and
                // the viewer's own power-up â€” so an empty view still updates.
                const currentHash = hashState(interpolated, activePowerUps, selfPowerUp);
                const prev = viewerState.get(ws);
                if (prev && prev.hash === currentHash) continue; // No change â€” skip

                viewerState.set(ws, {hash: currentHash, players: interpolated});

                // Send when something is visible OR the viewer is known: power-up
                // state can change while no other players are in view.
                if (viewer || interpolated.length > 0) {
                    // Apply delta compression for bots
                    const optimizedPlayers = interpolated
                    .map((p) => {
                        if (p.id && p.id.startsWith("bot-")) {
                            const delta = computeDeltaSnapshot(p.id, p);
                            return delta; // Returns delta object (may have unchanged: true)
                        }
                        return p; // Humans sent as full state
                    })
                    .filter((p) => p !== null); // Remove null entries only

                    const viewerPayload = {
                        type: "snapshot",
                        p: optimizedPlayers,
                        o: obstacles,
                        t: serverTick,
                        tc: tinCans,
                        pu: activePowerUps,
                        selfPowerUp,
                    };
                    ws.send(encode(viewerPayload), {binary: true});
                }
            }
            break;
        }
        case "botFell": {
            const oldId = msg.playerId;
            if (!bots.has(oldId)) break;

            const slotMatch = oldId.match(/^bot-(\d+)$/);
            const slot = slotMatch ? parseInt(slotMatch[1], 10) : null;

            bots.delete(oldId);
            playerPositions.delete(oldId);
            for (const map of viewerLastY.values()) map.delete(oldId);
            for (const [ws] of clients) {
                if (ws.readyState === WebSocket.OPEN) {
                    ws.send(encode({type: "removePlayer", id: oldId}), {binary: true});
                }
            }
            // Respawn in the same slot to maintain name consistency
            const fallenBot = bots.get(oldId);
            const fallenName = fallenBot?.name || oldId;
            spawnBot(slot, fallenName);
            debugLog(`[WS SERVER] Bot fell, respawned in slot ${slot}: ${oldId} (was ${fallenName})`);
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
        username: null, // Will be set when client sends pos message
    });

    debugLog(`[WS SERVER] Client connected: ${playerId}`);

    // Send welcome message with playerId and initial bot positions so client can render bots immediately
    const initialBots = [...bots.values()].map((bot) => ({
        id: bot.id,
        name: bot.name,
        skin: bot.skin,
        pos: bot.pos || [0, 30, 0], // Default spawn height if not yet initialized
    }));
    ws.send(encode({type: "welcome", playerId, bots: initialBots}), {binary: true});

    // Tell worker to create a physics body for this player with default skin
    // Username will be sent later via pos message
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
                    // Legacy position handler (teleport) - also used for initial skin/username on connect
                    if (msg.skin) {
                        client.skin = msg.skin;
                    }
                    if (msg.username) {
                        client.username = msg.username;
                        // Forward username to physics worker
                        worker.postMessage({
                            type: "setUsername",
                            playerId,
                            username: msg.username,
                        });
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
                        name: msg.name,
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

                case "impact": {
                    // A sliding player reports a collision. Only bot victims are
                    // tracked here (no health / power-up authority yet).
                    const attackerId = client.playerId;
                    const victimId = msg.victimId;
                    if (typeof victimId !== "string") break;

                    const bot = bots.get(victimId);
                    if (!bot) break;

                    bot.lastHitAt = Date.now();
                    bot.lastAttackerId = attackerId;
                    bot.lastHitPos = Array.isArray(msg.position) ? msg.position : null;
                    break;
                }

                case "collectPowerUp": {
                    // Authority: the collector is always the socket's player.
                    // Any client-supplied collectorId is ignored.
                    const collectorId = client.playerId;
                    const powerUpId = msg.powerUpId;
                    if (typeof powerUpId !== "number") break;

                    const powerUp = getActivePowerUps().find((pu) => pu.id === powerUpId);
                    if (!powerUp) break;

                    const collectorPos = playerPositions.get(collectorId);
                    if (!collectorPos) break;

                    // Horizontal reach check (power-ups sit at y=50 while dropping).
                    if (!isWithinCollectionDistance(collectorPos, powerUp.position)) break;

                    const collected = handleCollection(powerUpId, collectorId, broadcastToClients);
                    if (!collected) break;

                    const expiresAt = resolvePowerUpExpiresAt({
                        category: collected.category,
                        rarity: collected.rarity,
                    });
                    const powerUpPayload = {
                        category: collected.category,
                        rarity: collected.rarity,
                        expiresAt,
                    };
                    // Apply to the worker and confirm to the collecting client.
                    worker.postMessage({type: "setPowerUp", playerId: collectorId, powerUp: powerUpPayload});
                    ws.send(encode({type: "setPowerUp", powerUp: powerUpPayload}), {binary: true});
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
        playerSlideUntil.delete(playerId);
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

// Initialize deterministic bot name seed (shared with client)
// Use a fixed seed for now; in production could be derived from match ID
botNameSeed = 0x12345678; // Fixed seed for deterministic bot names

// --- BOT INITIALIZATION ---
for (let i = 0; i < BOT_COUNT; i++) spawnBot();

// --- POWER-UP SPAWN LOOP ---
startSpawnLoop(broadcastToClients);

// Track how many bots have received their initial position
let botsPositionInitialized = 0;

// --- BOT AI LOOP (30Hz, every 2 physics ticks at 60Hz) ---
let botTick = 0;
// --- TEMP BOT LOCATION DIAGNOSTIC ---
let lastBotPosLogAt = 0;
// --- END TEMP BOT LOCATION DIAGNOSTIC ---
setInterval(() => {
    botTick++;
    const now = Date.now();

    // Wait for all bots to receive their initial position before running AI
    if (botsPositionInitialized < BOT_COUNT) {
        return;
    }

    for (const [botId, bot] of bots) {
        // Skip bots without valid position (shouldn't happen after init)
        if (!bot.pos) {
            debugLog("bot", "[BOT AI] %s (%s) has no position, skipping", botId, bot.name);
            continue;
        }

        // Find nearest human player (exclude bots).
        let nearestPlayer = null;
        let nearestDist = Infinity;
        let nearestId = null;

        for (const [pid, pos] of playerPositions) {
            if (!pid || pid.startsWith("bot-")) continue; // skip bots
            const dx = pos.x - bot.pos.x;
            const dz = pos.z - bot.pos.z;
            const dist = Math.hypot(dx, dz);
            if (dist < nearestDist) {
                nearestDist = dist;
                nearestPlayer = pos;
                nearestId = pid;
            }
        }

        // Run-away detection: velocity component moving away from the bot.
        let playerRetreating = false;
        if (nearestPlayer && bot.pos && nearestDist > 5) {
            const dx = bot.pos.x - nearestPlayer.x;
            const dz = bot.pos.z - nearestPlayer.z;
            const away = (dx * (nearestPlayer.vx || 0) + dz * (nearestPlayer.vz || 0)) / nearestDist;
            if (away > 3) playerRetreating = true;
        }
        // Second signal: distance grew markedly since the last sample.
        if (
            nearestPlayer &&
            Number.isFinite(bot.lastDist) &&
            now - bot.lastDistAt >= 500 &&
            nearestDist > bot.lastDist + 1
        ) {
            playerRetreating = true;
        }
        bot.playerRetreating = playerRetreating;
        bot.lastDist = nearestDist;
        bot.lastDistAt = now;

        const playerSliding = nearestId ? now < (playerSlideUntil.get(nearestId) || 0) : false;
        const hitRecently = now - (bot.lastHitAt || 0) < 1500;

        // Near miss: the player slid within 4 m without actually hitting the bot.
        if (nearestPlayer && playerSliding && nearestDist <= 4 && now - (bot.lastHitAt || 0) > 500) {
            bot.lastNearMissAt = now;
            bot.nearMissBy = nearestId;
        }

        // Expire a finished power-up before deciding whether to seek another.
        if (bot.mind.powerUp && now >= bot.mind.powerUp.expiresAt) {
            bot.mind.powerUp = null;
        }

        // Power-up targeting: find nearest visible power-up even when the bot
        // already holds one (the brain decides whether to collect via seed).
        let powerUpTarget = null;
        const activePowerUps = getActivePowerUps();
        let nearestPowerUpDist = Infinity;
        for (const pu of activePowerUps) {
            if (!bot.pos) continue;
            const dx = pu.position[0] - bot.pos.x;
            const dz = pu.position[2] - bot.pos.z;
            const dist = Math.hypot(dx, dz);
            // View cone check: bot forward is (-sin(camRot), -cos(camRot))
            const forwardX = -Math.sin(bot.camRot || 0);
            const forwardZ = -Math.cos(bot.camRot || 0);
            const toPowerUpX = dx / (dist || 1);
            const toPowerUpZ = dz / (dist || 1);
            const dot = forwardX * toPowerUpX + forwardZ * toPowerUpZ;
            if (dot > BOT_POWERUP_CONE_COS && dist < 50 && dist < nearestPowerUpDist) {
                // 60Â° cone, 50m range
                nearestPowerUpDist = dist;
                powerUpTarget = {x: pu.position[0], y: pu.position[1], z: pu.position[2], id: pu.id};
            }
        }

        // --- TEMP BOT LOCATION DIAGNOSTIC ---
        if (now - lastBotPosLogAt > 1000) {
            lastBotPosLogAt = now;
            debugLog(
                "bot",
                "[BOT SERVER POS] %s (%s) pos=(%.1f, %.1f, %.1f) nearestDist=%s",
                botId,
                bot.name,
                bot.pos?.x ?? 0,
                bot.pos?.y ?? 0,
                bot.pos?.z ?? 0,
                Number.isFinite(nearestDist) ? nearestDist.toFixed(1) : "n/a"
            );
        }
        // --- END TEMP BOT LOCATION DIAGNOSTIC ---

        // Build list of other bots for separation
        const otherBots = [...bots.values()].filter((b) => b.id !== botId);

        // Get physics state from bot for jump phase tracking
        const grounded = bot.grounded || false;
        const velocity = bot.velocity || {x: 0, y: 0, z: 0};

        const decision = decideBotAction({
            mind: bot.mind,
            botPos: bot.pos,
            target: nearestPlayer ? {...nearestPlayer, id: nearestId} : null,
            now,
            serverTick: currentServerTick, // Pass authoritative serverTick for timebase unification
            playerRetreating,
            playerSliding,
            hitRecently,
            nearMissRecently: now - (bot.lastNearMissAt || 0) < 1500,
            obstacles: worldObstacles,
            powerUpTarget,
            otherBots,
            // Physics state from worker (for jump phase tracking)
            grounded,
            velocity,
            // Animation config for jump timing (shared with physics worker)
            animConfig,
        });

        const targetPos = decision.targetPos || nearestPlayer || null;
        const steering = computeBotSteering({
            botPos: bot.pos,
            targetPos,
            rot: bot.camRot || 0, // Use camRot as initial rotation
            debugLabel: botId,
            personality: bot.mind.personality,
            otherBots,
            mode: bot.mind.mode,
        });
        // Brain decides slide/jump; edge avoidance stays inside computeBotSteering.
        steering.input.slide = !!decision.wantSlide;
        steering.input.jump = !!decision.wantJump;
        bot.camRot = steering.rot; // Use rot (camRot) for physics worker

        // Handle bot power-up collection â€” server-authoritative.
        if (decision.collectPowerUpId && bot.pos) {
            const powerUpId = decision.collectPowerUpId;
            const target = getActivePowerUps().find((pu) => pu.id === powerUpId);
            // Only collect what still exists and is genuinely in reach; never
            // collect remotely. Invalid attempts are simply retried next tick.
            if (target && isWithinCollectionDistance(bot.pos, target.position)) {
                const collected = handleCollection(powerUpId, botId, broadcastToClients);
                if (collected) {
                    const expiresAt = resolvePowerUpExpiresAt({
                        category: collected.category,
                        rarity: collected.rarity,
                    });
                    bot.mind.powerUp = {
                        category: collected.category,
                        rarity: collected.rarity,
                        expiresAt,
                    };
                    // Keep the worker's copy in lockstep with the bot's mind.
                    worker.postMessage({
                        type: "setPowerUp",
                        playerId: botId,
                        powerUp: {category: collected.category, rarity: collected.rarity, expiresAt},
                    });
                }
            }
        }

        // Bot reconciliation: track sent inputs with sequenceId for acknowledgment
        const sequenceId = ++botSequenceId;
        if (!botSentInputs.has(botId)) {
            botSentInputs.set(botId, new Map());
        }
        botSentInputs.get(botId).set(sequenceId, {
            input: steering.input,
            rot: steering.rot,
            facingRot: steering.facingRot,
            tick: currentServerTick + 1, // Match the tick sent to physics worker
        });
        // Limit history size
        if (botSentInputs.get(botId).size > BOT_RECONCILIATION_HISTORY) {
            const oldestSeq = Math.min(...botSentInputs.get(botId).keys());
            botSentInputs.get(botId).delete(oldestSeq);
        }

        worker.postMessage({
            type: "input",
            playerId: botId,
            input: steering.input,
            rot: steering.rot, // camRot for physics
            facingRot: steering.facingRot, // facingRot for model alignment
            tick: currentServerTick + 1, // Send for NEXT tick (like local player does netTick + 1)
            sequenceId, // For reconciliation
            skin: bot.skin || "egg",
        });
    }

    // --- TEMP BOT MODE DIAGNOSTIC (one line per second) ---
    if (now - lastBotModeLogAt > 1000) {
        lastBotModeLogAt = now;
        const summary = [...bots.values()]
        .map((b) => {
            const style = b.mind.evadeStyle ? `/${b.mind.evadeStyle}` : "";
            const dist = Number.isFinite(b.lastDist) ? b.lastDist.toFixed(1) : "n/a";
            return `${b.name}:${b.mind.mode}${style}@${dist}`;
        })
        .join(", ");
        debugLog("bot", summary);
    }
    // --- END TEMP BOT MODE DIAGNOSTIC ---
}, 1000 / BOT_AI_RATE_HZ); // 30Hz = every 2 physics ticks at 60Hz

wss.on("listening", () => {
    debugLog("[WS SERVER] WebSocket binary server listening on port 9208");
});

console.log("[WS Server] WebSocket Binary Auth Server is listening on port 9208");
