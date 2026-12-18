/**
 * NetworkBroadcaster — Handles client→server input broadcasting and server→client reconciliation
 * Adapter pattern: pure functions + injected sendUpdate for testability
 * Used by PlayerController for local player networking.
 */

const NET_TICK_RATE = 1 / 30; // 30Hz
const PHYSICS_TICK_RATE = 1 / 30; // 30Hz (gates velocity application)
const MAX_HISTORY = 120; // 2 seconds @ 60fps
const MAX_TELEPORT_RETRIES = 60;
const TELEPORT_CONFIRM_DIST = 0.5;
const DESYNC_POS_THRESHOLD = 0.3;
const DESYNC_VEL_THRESHOLD = 5;

/**
 * Create initial network state
 * @returns {Object} Network state object (mutated in place by stepNetwork)
 */
export function createInitialNetworkState() {
    return {
        netTick: 0,
        netAccumulator: 0,
        physicsAccumulator: 0,
        inputHistory: [], // [{ tick, pos, input, camRot, facingRot }]
        sentInputs: new Map(), // sequenceId -> { tick, pos, input, camRot, facingRot }
        teleportRetries: 0,
        pendingTeleport: null,
        pendingRespawn: false,
    };
}

/**
 * Step network simulation for one frame
 * @param {Object} params
 * @param {Object} params.rigidBodyRef - Player rigid body ref
 * @param {Function} params.sendUpdate - Function to send messages to server (mockable)
 * @param {Object} params.inputState - Current frame input {w,a,s,d,jump,walk,dash,slide}
 * @param {number} params.rotationY - Camera rotation Y
 * @param {number} params.facingRot - Character facing rotation
 * @param {number} params.delta - Frame delta time
 * @param {Object} params.netState - Network state from createInitialNetworkState (mutated)
 * @param {string} params.gameState - Current game state (for pause gating)
 * @returns {Object} { netState, broadcastCount }
 */
export function stepNetwork(params) {
    const {rigidBodyRef, sendUpdate, inputState, rotationY, facingRot, delta, netState, gameState} = params;

    let broadcastCount = 0;

    // Gate: don't broadcast if not in live play state
    const SIM_RUNNING_STATES = new Set(["PLAYING", "BATTLE", "DROP", "PREMATCH", "LOBBY"]);
    if (!SIM_RUNNING_STATES.has(gameState)) {
        return {netState, broadcastCount};
    }

    // 1. Apply pending teleport OUTSIDE the physics step
    if (netState.pendingTeleport) {
        const raw = netState.pendingTeleport;
        const t = sanitizeTeleportTarget(raw);

        if (!t) {
            netState.pendingTeleport = null;
            netState.teleportRetries = 0;
        } else if ((netState.teleportRetries = (netState.teleportRetries || 0) + 1) > MAX_TELEPORT_RETRIES) {
            netState.pendingTeleport = null;
            netState.teleportRetries = 0;
        } else if (rigidBodyRef.current) {
            const current = rigidBodyRef.current.translation();
            const cx = Number(current?.x),
                cy = Number(current?.y),
                cz = Number(current?.z);

            if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz)) {
                // Corrupt body — force it back onto the target and zero all motion
                try {
                    rigidBodyRef.current.setTranslation(t, true);
                    rigidBodyRef.current.setLinvel({x: 0, y: 0, z: 0}, true);
                    rigidBodyRef.current.setAngvel({x: 0, y: 0, z: 0}, true);
                } catch {}
            } else {
                const dx = cx - t.x,
                    dy = cy - t.y,
                    dz = cz - t.z;
                const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

                if (dist < TELEPORT_CONFIRM_DIST) {
                    netState.pendingTeleport = null;
                    netState.teleportRetries = 0;
                    if (sendUpdate) sendUpdate({pos: [t.x, t.y, t.z], force: true});
                } else {
                    // Re-apply: wake, translate, zero velocity
                    try {
                        rigidBodyRef.current.wakeUp();
                        rigidBodyRef.current.setTranslation({x: t.x, y: t.y, z: t.z}, true);
                        rigidBodyRef.current.setLinvel({x: 0, y: 0, z: 0}, true);
                        rigidBodyRef.current.setAngvel({x: 0, y: 0, z: 0}, true);
                    } catch {}
                    if (sendUpdate) sendUpdate({pos: [t.x, t.y, t.z], force: true});
                }
            }
        }
    }

    // 2. Apply pending respawn
    if (netState.pendingRespawn) {
        netState.pendingRespawn = false;
        if (rigidBodyRef.current) {
            rigidBodyRef.current.wakeUp();
            rigidBodyRef.current.setTranslation({x: 0, y: 103, z: 0}, true);
            rigidBodyRef.current.setLinvel({x: 0, y: 0, z: 0}, true);
            rigidBodyRef.current.setAngvel({x: 0, y: 0, z: 0}, true);
            if (sendUpdate) sendUpdate({pos: [0, 103, 0], force: true});
        }
        return {netState, broadcastCount};
    }

    // 3. Net tick accumulator (30Hz)
    netState.netAccumulator = (netState.netAccumulator || 0) + delta;
    if (netState.netAccumulator >= NET_TICK_RATE) {
        netState.netTick = (netState.netTick || 0) + 1;
        netState.netAccumulator -= NET_TICK_RATE;

        // Build current input message
        const currentInput = {
            w: !!inputState.w,
            a: !!inputState.a,
            s: !!inputState.s,
            d: !!inputState.d,
            jump: !!inputState.jump,
            walk: !!inputState.walk,
            dash: !!inputState.dash,
            slide: !!inputState.slide,
        };

        // Send INPUT for the NEXT tick (netTick + 1)
        if (sendUpdate) {
            const sequenceId = sendUpdate({
                type: "input",
                tick: netState.netTick + 1,
                input: currentInput,
                camRot: rotationY,
                facingRot: facingRot,
            });

            // Track sent input by sequenceId for reconciliation
            if (sequenceId !== undefined) {
                if (!netState.sentInputs) netState.sentInputs = new Map();
                const pos = rigidBodyRef.current?.translation?.();
                netState.sentInputs.set(sequenceId, {
                    tick: netState.netTick + 1,
                    pos: pos ? {x: pos.x, y: pos.y, z: pos.z} : {x: 0, y: 0, z: 0},
                    input: currentInput,
                    camRot: rotationY,
                    facingRot: facingRot,
                });
            }

            // 2. Send LEGACY POSITION (every 2 ticks)
            if (netState.netTick % 2 === 0 && rigidBodyRef.current) {
                const pos = rigidBodyRef.current.translation();
                sendUpdate({
                    pos: [pos.x, pos.y, pos.z],
                    rot: rotationY,
                    facingRot: facingRot,
                    anim: {
                        mv: inputState.moving || false,
                        dir: inputState.moveDir || "for",
                        jp: inputState.jumpPhase || "none",
                        spr: !inputState.walk,
                    },
                });
            }

            // 3. Record History for Reconciliation
            if (rigidBodyRef.current) {
                const pos = rigidBodyRef.current.translation();
                netState.inputHistory.push({
                    tick: netState.netTick + 1,
                    pos: {x: pos.x, y: pos.y, z: pos.z},
                    input: currentInput,
                    camRot: rotationY,
                    facingRot: facingRot,
                });

                // Keep history buffer manageable
                if (netState.inputHistory.length > MAX_HISTORY) {
                    netState.inputHistory.shift();
                }
            }

            broadcastCount++;
        }
    }

    // 4. Physics velocity gating (30Hz to match server)
    netState.physicsAccumulator = (netState.physicsAccumulator || 0) + delta;

    return {netState, broadcastCount};
}

/**
 * Handle server reconciliation
 * @param {Object} netState - Network state
 * @param {Object} serverState - Server state { pos, vel, tick, lastProcessedSeq }
 * @param {Object} rigidBodyRef - Player rigid body ref
 * @returns {Object} { shouldSnap, correctedPos, correctedVel, unacknowledgedInputs }
 */
export function handleReconciliation(netState, serverState, rigidBodyRef) {
    if (!serverState || !rigidBodyRef.current) {
        return {shouldSnap: false};
    }

    // Find the history entry for this tick
    const historyEntry = netState.inputHistory.find((e) => e.tick === serverState.tick);
    if (!historyEntry) {
        return {shouldSnap: false};
    }

    const {pos: sPos, vel: sVel} = serverState;

    // Guard against NaN/Infinity in server state
    const posValid = sPos && sPos.length === 3 && sPos.every((v) => Number.isFinite(v));
    const velValid = sVel && sVel.length === 3 && sVel.every((v) => Number.isFinite(v));

    if (!posValid) {
        return {shouldSnap: false, reason: "non-finite position"};
    }

    const pos = historyEntry.pos;
    const diff = Math.sqrt(Math.pow(pos.x - sPos[0], 2) + Math.pow(pos.z - sPos[2], 2));

    // Check for desync
    if (diff > DESYNC_POS_THRESHOLD) {
        // Authoritative Snap
        const correctedPos = {x: sPos[0], y: sPos[1], z: sPos[2]};
        let correctedVel = null;

        if (velValid) {
            correctedVel = {
                x: Number.isFinite(sVel[0]) ? sVel[0] : 0,
                y: Number.isFinite(sVel[1]) ? sVel[1] : 0,
                z: Number.isFinite(sVel[2]) ? sVel[2] : 0,
            };
        }

        // Update history entry with server's authoritative position
        historyEntry.pos = {...correctedPos};

        // RE-APPLY UNACKNOWLEDGED INPUTS
        const unacknowledged = Array.from(netState.sentInputs.entries())
        .filter(([, entry]) => entry.tick > serverState.tick)
        .sort((a, b) => a[1].tick - b[1].tick)
        .map(([, entry]) => entry);

        // Cleanup acknowledged sentInputs
        const lastSeq = serverState.lastProcessedSeq;
        if (lastSeq !== undefined && netState.sentInputs) {
            for (const [seqId] of netState.sentInputs.entries()) {
                if (seqId <= lastSeq) {
                    netState.sentInputs.delete(seqId);
                }
            }
        }

        // Cleanup old history
        netState.inputHistory = netState.inputHistory.filter((e) => e.tick > serverState.tick);

        return {
            shouldSnap: true,
            correctedPos,
            correctedVel,
            unacknowledgedInputs: unacknowledged,
        };
    }

    // Velocity drift reconciliation
    if (velValid && rigidBodyRef.current) {
        const clientVel = rigidBodyRef.current.linvel();
        const velDiff = Math.sqrt(Math.pow(clientVel.x - sVel[0], 2) + Math.pow(clientVel.z - sVel[2], 2));
        if (velDiff > DESYNC_VEL_THRESHOLD) {
            return {
                shouldSnap: true,
                correctedPos: null,
                correctedVel: {
                    x: Number.isFinite(sVel[0]) ? sVel[0] : 0,
                    y: Number.isFinite(sVel[1]) ? sVel[1] : 0,
                    z: Number.isFinite(sVel[2]) ? sVel[2] : 0,
                },
                unacknowledgedInputs: [],
            };
        }
    }

    return {shouldSnap: false};
}

/**
 * Queue a teleport
 */
export function queueTeleport(netState, target) {
    netState.pendingTeleport = target;
    netState.teleportRetries = 0;
}

/**
 * Queue a respawn
 */
export function queueRespawn(netState) {
    netState.pendingRespawn = true;
}

/**
 * Sanitize teleport target
 */
function sanitizeTeleportTarget(t) {
    if (!t) return null;
    const x = Number(t.x),
        y = Number(t.y),
        z = Number(t.z);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;

    const TELEPORT_BOUNDS = {x: 290, yMin: -50, yMax: 400, z: 290};
    return {
        x: Math.max(-TELEPORT_BOUNDS.x, Math.min(TELEPORT_BOUNDS.x, x)),
        y: Math.max(TELEPORT_BOUNDS.yMin, Math.min(TELEPORT_BOUNDS.yMax, y)),
        z: Math.max(-TELEPORT_BOUNDS.z, Math.min(TELEPORT_BOUNDS.z, z)),
    };
}

/**
 * Re-apply unacknowledged inputs after reconciliation snap
 * @param {Array} unacknowledged - Array of input history entries
 * @param {Object} rigidBodyRef - Player rigid body ref
 * @param {number} camRot - Camera rotation for re-application
 */
export function reapplyInputs(unacknowledged, rigidBodyRef, camRot, computeVelocity, getWalkSpeed, getSprintSpeed) {
    if (!rigidBodyRef.current || !unacknowledged.length) return;

    unacknowledged.forEach((entry) => {
        const {input, camRot: entryCamRot} = entry;
        const walk = input.walk;
        const speed = walk ? getWalkSpeed() : getSprintSpeed();

        const moveInput = {
            w: input.w ? 1 : 0,
            a: input.a ? 1 : 0,
            s: input.s ? 1 : 0,
            d: input.d ? 1 : 0,
            mobileInputX: 0,
            mobileInputY: 0,
            gpAxesLx: 0,
            gpAxesLy: 0,
        };

        const {vx: moveX, vz: moveZ} = computeVelocity(moveInput, entryCamRot, speed);

        if (moveX !== 0 || moveZ !== 0) {
            const currentVel = rigidBodyRef.current.linvel();
            const safeMoveX = Number.isFinite(moveX) ? moveX : 0;
            const safeMoveZ = Number.isFinite(moveZ) ? moveZ : 0;
            const safeY = Number.isFinite(currentVel.y) ? currentVel.y : 0;
            rigidBodyRef.current.setLinvel({x: safeMoveX, y: safeY, z: safeMoveZ}, true);
        }
    });
}
