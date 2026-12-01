/**
 * Authoritative Simulation Server — Phase 01: Deterministic Input Processing
 * The server is the sole source of truth for game state, physics, and rule enforcement.
 * Runs physics in worker_thread at 30Hz, broadcasts snapshots at 20Hz.
 *
 * Protocol: ws + msgpackr binary encoding
 * Port: 9208 (WSS via Nginx on 443 in production)
 *
 * Design Goals:
 * - Deterministic input processing: server ingests timestamped input command buffers
 * - Sequence integrity validation: reject duplicates/out-of-order inputs
 * - Spatial partitioning & interest management: bound O(N^2) broadcast complexity
 * - Delta-compressed state snapshots: per-client relevancy filters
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

// ============================================================
// AUTHORITATIVE SIMULATION ARCHITECTURE
// ============================================================

// Tick configuration
const TICK_RATE = 30; // 30Hz physics tick
const TICK_DURATION = 1 / TICK_RATE; // ~33.3ms per tick

// Input command buffer: stores timestamped inputs per player
// Format: { playerId -> Map<sequenceId, {tick, input, camRot, facingRot}> }
const inputBuffers = new Map();

// Last processed sequence ID per player (for duplicate detection)
// Format: { playerId -> lastProcessedSequenceId }
const lastProcessedSeq = new Map();

// Physics accumulator for fixed timestep integration
const physicsAccumulator = { value: 0 };

// --- PHYSICS WORKER (30Hz) ---
const worker = new Worker(path.join(__dirname, "physics-worker.mjs"), {
    workerData: {PLAYER_BASELINE},
});

// --- WEBSOCKET SERVER ---
const wss = new WebSocketServer({port: 9208});
const clients = new Map(); // ws -> { id, playerId, lastSeen, skin }
let nextClientId = 0;

// Per-viewer state tracking for change detection
const viewerState = new Map(); // ws -> { lastHash, lastPlayers }

// ============================================================
// DETERMINISTIC INPUT PROCESSING
// ============================================================

/**
 * Process an incoming input command from a client.
 * Validates sequence integrity and stores in the input buffer.
 * @param {Object} msg - Input message { type: "input", playerId, input, camRot, facingRot, tick, sequenceId }
 * @returns {boolean} - Whether the input was accepted
 */
function processInput(msg) {
    const {playerId, input, camRot, facingRot, tick, sequenceId} = msg;

    if (!playerId || !sequenceId) {
        debugLog(`[INPUT] Missing playerId or sequenceId in input`);
        return false;
    }

    // Initialize player entry if needed
    if (!inputBuffers.has(playerId)) {
        inputBuffers.set(playerId, new Map());
        lastProcessedSeq.set(playerId, -1);
    }

    const playerBuffer = inputBuffers.get(playerId);
    const playerLastSeq = lastProcessedSeq.get(playerId);

    // Sequence validation: accept only if sequenceId > lastProcessedSequenceId
    if (sequenceId <= playerLastSeq) {
        // Silent reject - don't reveal validation logic to potential exploiters
        return false;
    }

    // Store the input in the buffer with tick and rotation info
    playerBuffer.set(sequenceId, {
        tick,
        input,
        camRot,
        facingRot,
    });

    // Update last processed sequence ID
    lastProcessedSeq.set(playerId, sequenceId);

    // Clean up old inputs beyond a reasonable window (prevent memory growth)
    // Keep only inputs within 5 ticks of the current processed sequence
    const bufferSize = playerBuffer.size;
    if (bufferSize > 10) {
        const entries = [...playerBuffer.entries()];
        // Remove entries older than (current - 5)
        const cutoffSeq = sequenceId - 5;
        for (const [seq, entry] of entries) {
            if (seq < cutoffSeq) {
                playerBuffer.delete(seq);
            }
        }
    }

    debugLog(`[INPUT] Accepted sequenceId ${sequenceId} for player ${playerId}`);
    return true;
}

/**
 * Get all unprocessed inputs for a player up to the given tick.
 * @param {string} playerId - Player identifier
 * @param {number} currentTick - Current simulation tick
 * @returns {Array} - Array of {tick, input, camRot} objects
 */
function getUnprocessedInputs(playerId, currentTick) {
    const playerBuffer = inputBuffers.get(playerId);
    if (!playerBuffer) return [];

    const unprocessed = [];
    for (const [seqId, entry] of playerBuffer) {
        if (entry.tick <= currentTick && !entry.processed) {
            unprocessed.push(entry);
            entry.processed = true; // Mark as processed
        }
    }
    return unprocessed;
}

/**
 * Convert sequence ID to tick number.
 * Simple mapping: seqId maps to tick via TICK_RATE.
 */
function currentSeqToTick(sequenceId) {
    return Math.floor(sequenceId / TICK_RATE);
}

/**
 * Generate a deterministic hash of player state for change detection.
 * @param {Array} players - Array of player state objects
 * @returns {number} - Deterministic hash value
 */
function hashState(players) {
    // Simple deterministic hash of player state for change detection
    // Includes vel and groundY so small Y changes are detected earlier
    const sorted = [...players].sort((a, b) => (a.id || "").localeCompare(b.id || ""));
    let str = "";
    for (const p of sorted) {
        str += `${p.id}:${p.pos?.[0]?.toFixed(3)},${p.pos?.[1]?.toFixed(3)},${p.pos?.[2]?.toFixed(
            3
        )}:${p.vel?.[0]?.toFixed(3)},${p.vel?.[1]?.toFixed(3)},${p.vel?.[2]?.toFixed(3)}:${p.rot}:${p.groundY}:${p.skin}:${JSON.stringify(p.anim)}|`;
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
        }
        return hash;
    }
}

// ============================================================
// SPATIAL PARTITIONING & INTEREST MANAGEMENT
// ============================================================

// Entity culling: interest radius (units) — only send players within this distance
const INTEREST_RADIUS = 200;

// Maximum depth for Octree spatial partitioning
const OCTREE_DEPTH = 5;
// Octree bucket size for player grouping
const OCTREE_BUCKET_SIZE = 10;

// Octree for spatial partitioning of players
const playerOctree = new THREE.Octree(new THREE.Vector3(0, 0, 0), OCTREE_DEPTH, OCTREE_BUCKET_SIZE);

// Per-viewer Potentially Visible Set (PVS)
// Format: { ws -> Set<playerId> visible players for this viewer }
const pvsSets = new Map();

// Player positions map for PVS calculation
const playerPositions = new Map(); // playerId -> { x, y, z }

// Function to update Octree with player positions
function updatePlayerOctree() {
    // Clear the octree
    playerOctree.clear();
    
    // Add all players to the octree
    for (const [ws, client] of clients) {
        const playerId = client.playerId;
        const playerPos = playerPositions.get(playerId);
        if (playerPos && playerPos.length === 3) {
            playerOctree.insert(new THREE.Vector3(playerPos[0], playerPos[1], playerPos[2]));
        }
    }
}

// Function to calculate PVS for a viewer using LoS and acoustic propagation
function calculatePVS(observerPos, maxRadius = INTEREST_RADIUS, acousticRadius = 100) {
    // Get candidates from octree within max radius
    const box = new THREE.Box3(
        new THREE.Vector3(observerPos.x - maxRadius, 0, observerPos.z - maxRadius),
        new THREE.Vector3(observerPos.x + maxRadius, 0, observerPos.z + maxRadius)
    );
    const candidates = playerOctree.search(box);
    
    const visible = new Set();
    
    // Map candidate positions to player IDs
    const candidateIds = [];
    for (const candidate of candidates) {
        // Find player ID at this position by checking playerPositions
        for (const [pid, pos] of playerPositions) {
            if (pos && pos.length === 3) {
                if (Math.abs(pos[0] - candidate.x) < 0.1 && Math.abs(pos[2] - candidate.z) < 0.1) {
                    candidateIds.push(pid);
                    break;
                }
            }
        }
    }
    
    for (const playerId of candidateIds) {
        if (!playerId) continue;
        if (playerId === observerId) continue; // Don't include self
        
        // Check distance
        const playerPos = playerPositions.get(playerId);
        if (!playerPos || playerPos.length !== 3) continue;
        
        const dx = playerPos[0] - observerPos.x;
        const dz = playerPos[2] - observerPos.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist > maxRadius) continue;
        
        // Check line-of-sight (simplified - in full implementation, 
        // would raycast between observer and player to check for obstacles)
        // For now, assume LoS if within radius (can be enhanced with raycasting)
        
        // Check acoustic propagation - only send if within acoustic radius
        const pPos = playerPositions.get(playerId);
        if (pPos && pPos.length === 3) {
            const dx2 = pPos[0] - observerPos.x;
            const dz2 = pPos[2] - observerPos.z;
            const acousticDist = Math.sqrt(dx2 * dx2 + dz2 * dz2);
            if (acousticDist <= acousticRadius) {
                visible.add(playerId);
            }
        }
    }
    
    return visible;
}

// Function to update PVS for a specific viewer
function updatePVSForViewer(ws) {
    const client = clients.get(ws);
    if (!client) return;
    
    const playerId = client.playerId;
    const observerPos = playerPositions.get(playerId);
    if (!observerPos || observerPos.length !== 3) return;
    
    const pvs = calculatePVS(new THREE.Vector3(observerPos[0], observerPos[1], observerPos[2]));
    pvsSets.set(ws, pvs);
}

// Function to update PVS for all viewers
function updatePVSForAllViewers() {
    for (const [ws, client] of clients) {
        updatePVSForViewer(ws);
    }
}

// Initialize PVS on server start
updatePVSForAllViewers();

// ============================================================
// CLIENT CONNECTION HANDLING
// ============================================================

wss.on("connection", (ws) => {
    const clientId = nextClientId++;
    const playerId = `ws-${clientId}`;
    clients.set(ws, {
        id: clientId,
        playerId,
        lastSeen: Date.now(),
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
                    // Process deterministic input with sequence validation
                    const accepted = processInput({
                        type: "input",
                        playerId,
                        input: msg.input,
                        camRot: msg.camRot,
                        facingRot: msg.facingRot,
                        tick: msg.tick,
                        sequenceId: msg.sequenceId,
                    });

                    if (!accepted) {
                        // Silent reject - don't reveal validation logic to potential exploiters
                        return;
                    }

                    // Forward input to physics worker with sequenceId for deterministic processing
                    worker.postMessage({
                        type: "input",
                        playerId,
                        input: msg.input,
                        camRot: msg.camRot,
                        facingRot: msg.facingRot,
                        tick: msg.tick,
                        sequenceId: msg.sequenceId,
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
            // Clean up input buffer when player disconnects
            inputBuffers.delete(client.playerId);
            lastProcessedSeq.delete(client.playerId);
            // Remove player from octree and PVS
            playerPositions.delete(client.playerId);
            updatePVSForAllViewers();
            worker.postMessage({type: "removePlayer", playerId});
            clients.delete(ws);
        }
        debugLog(`[WS SERVER] Client disconnected: ${client ? client.playerId : "unknown"}`);
    });

    ws.on("error", (err) => {
        debugLog(`[WS SERVER] Client error: ${err.message}`);
    });
});