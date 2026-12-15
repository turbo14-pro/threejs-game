import {useEffect, useRef} from "react";
import {encode, decode} from "msgpackr";
import {useGameStore} from "../store/useGameStore";
import {debugLog, debugWarn, debugError} from "../utils/debugLog.js";
import {createInputSequenceTracker} from "../utils/inputSequence.js";
import {getServerConfig} from "../config/envConfig.js";

// --- TEMP BOT LOCATION DIAGNOSTIC ---
let lastBotSnapshotLogAt = 0;
// --- END TEMP BOT LOCATION DIAGNOSTIC ---

/**
 * THE MULTIPLAYER HOOK
 * Handles the connection and syncing with the WS binary server.
 * Replaces Geckos.io WebRTC with native WebSocket + msgpackr binary protocol.
 */
export function useNetworking() {
    const wsRef = useRef(null);
    const sequenceTracker = useRef(createInputSequenceTracker());
    const playerIdRef = useRef(null);
    const gameState = useGameStore((state) => state.game.state);
    const updateRemotePlayers = useGameStore((state) => state.updateRemotePlayers);
    const removeRemotePlayer = useGameStore((state) => state.removeRemotePlayer);
    const setNetworkId = useGameStore((state) => state.setNetworkId);
    const setNetworkStatus = useGameStore((state) => state.setNetworkStatus);
    const triggerKnockback = useGameStore((state) => state.triggerKnockback);
    const addShockwave = useGameStore((state) => state.addShockwave);
    const triggerRipple = useGameStore((state) => state.triggerRipple);
    const setWsRef = useGameStore((state) => state.setWsRef);

    useEffect(() => {
        // Only connect when we are in the game
        if (gameState === "MENU") {
            if (wsRef.current) {
                try {
                    wsRef.current.close();
                } catch (e) {
                    debugWarn("Error closing WS connection during MENU transition:", e);
                }
                wsRef.current = null;
                playerIdRef.current = null;
                setNetworkStatus("OFFLINE");
            }
            return;
        }

        // --- DEBUG TRACE: START ---
        const isDev = import.meta.env.DEV;

        debugLog(
            "multiplayer",
            "%c 📡 [Network Trace] Starting WS Connection Sequence...",
            "color: #00ff88; font-weight: bold;"
        );
        debugLog("multiplayer", "   > Mode:", isDev ? "DEVELOPMENT" : "PRODUCTION");

        // Derive the WS URL via the central env config (single source of truth).
        let serverConfig;
        try {
            serverConfig = getServerConfig({isDev});
        } catch (err) {
            debugError(err.message);
            setNetworkStatus("ERROR");
            return;
        }
        const {wsUrl} = serverConfig;

        debugLog("multiplayer", "   > WS URL:", wsUrl);

        // Tell the UI we are looking for the server
        setNetworkStatus("CONNECTING");

        // Connect to the WS binary server
        const ws = new WebSocket(wsUrl);
        ws.binaryType = "arraybuffer";
        wsRef.current = ws;
        setWsRef(ws);

        debugLog("multiplayer", "   > WebSocket Created. Waiting for open...");

        ws.onopen = () => {
            debugLog(
                "multiplayer",
                "%c ✅ [Network Trace] WS Handshake Success!",
                "color: #00ff88; font-weight: bold;"
            );
            setNetworkStatus("ONLINE");

            // Send initial player info (skin, position, username) as a pos message
            const initialSkin = useGameStore.getState().player.selectedSkin;
            const username = useGameStore.getState().player.username;
            ws.send(
                encode(
                    {
                        type: "pos",
                        skin: initialSkin,
                        username: username,
                        pos: [0, 103, 0],
                        rot: Math.PI,
                        anim: {mv: false, dir: "for", jp: "none", spr: true},
                    },
                    {binary: true}
                )
            );
        };

        ws.onmessage = (event) => {
            const data = decode(new Uint8Array(event.data));

            switch (data.type) {
                case "welcome": {
                    // Server assigns our playerId — store it for tagging inputs
                    playerIdRef.current = data.playerId;
                    setNetworkId(data.playerId);
                    debugLog("multiplayer", "   > Assigned playerId:", data.playerId);
                    
                    // Handle initial bot positions from welcome message
                    if (data.bots && Array.isArray(data.bots)) {
                        const remotePlayers = {};
                        for (const bot of data.bots) {
                            remotePlayers[bot.id] = {
                                id: bot.id,
                                pos: bot.pos,
                                rot: 0,
                                skin: bot.skin,
                                anim: {mv: false, dir: "for", jp: "none", spr: false, sl: false},
                                tick: 0,
                                groundY: -1,
                                sliding: false,
                                powerUp: null,
                                name: bot.name,
                                full: true,
                            };
                        }
                        // Use the store's updateRemotePlayers to add initial bots
                        useGameStore.getState().updateRemotePlayers(Object.values(remotePlayers));
                        debugLog("multiplayer", "   > Initial bots from welcome:", data.bots.length);
                    }
                    break;
                }

                case "snapshot": {
                    // Handle { p: [...], t: serverTick } snapshot format
                    const players = data.p || [];
                    const serverTick = data.t;

                    // --- TEMP BOT LOCATION DIAGNOSTIC ---
                    const botLogNow = Date.now();
                    const shouldLogBotSnapshot = botLogNow - lastBotSnapshotLogAt > 1000;
                    if (shouldLogBotSnapshot) {
                        lastBotSnapshotLogAt = botLogNow;
                        const bots = players.filter((p) => typeof p?.id === "string" && p.id.startsWith("bot-"));
                        debugLog(
                            "bot",
                            "[BOT SNAPSHOT] total=%d bots=%d",
                            players.length,
                            bots.length,
                            bots.map((b) => ({id: b.id, pos: b.pos}))
                        );
                        if (bots.length === 0) {
                            debugLog(
                                "bot",
                                "[BOT SNAPSHOT] NO bots in payload (total=%d) ids=%o",
                                players.length,
                                players.map((p) => p?.id)
                            );
                        }
                    }
                    // --- END TEMP BOT LOCATION DIAGNOSTIC ---

                    players.forEach((p) => {
                        if (p.pos) {
                            /*console.log(`[NETWORKING HOOK RECEIVE] player=${p.id} posY=${p.pos[1]?.toFixed(2)}`);*/
                        }
                    });
                    updateRemotePlayers(players);

                    // --- TEMP BOT LOCATION DIAGNOSTIC ---
                    if (shouldLogBotSnapshot) {
                        debugLog(
                            "bot",
                            "[BOT SNAPSHOT] remotePlayers bots in store=%d",
                            Object.keys(useGameStore.getState().remotePlayers ?? {}).filter((id) =>
                                id.startsWith("bot-")
                            ).length
                        );
                    }
                    // --- END TEMP BOT LOCATION DIAGNOSTIC ---

                    // Update server tick in store for LatencyGraph
                    if (serverTick !== undefined) {
                        useGameStore.getState().setServerTick(serverTick);
                    }

                    // Server-authoritative power-ups: the global coin list and
                    // this player's own active power-up.
                    useGameStore.getState().setPowerUps(data.pu || []);
                    useGameStore.getState().setServerPowerUp(data.selfPowerUp ?? null);

                    // Server-authoritative tinCans: update shared state
                    // Convert array from server to object keyed by ID for store
                    if (data.tc) {
                        const tinCansObj = {};
                        for (const can of data.tc) {
                            tinCansObj[can.id] = can;
                        }
                        useGameStore.getState().setTinCans(tinCansObj);
                    }
                    break;
                }

                case "phase_change": {
                    // Server-authoritative match phase change
                    const {phase, timer} = data;
                    useGameStore.getState().setTimer(timer);
                    useGameStore.getState().setMatchPhase(phase);
                    debugLog("multiplayer", "Received phase change:", phase, "timer:", timer);
                    break;
                }

                case "timer_tick": {
                    // Server timer tick - update remaining time
                    const {remaining} = data;
                    useGameStore.getState().setTimer(remaining);
                    debugLog("multiplayer", "Timer tick:", remaining, "s remaining");
                    break;
                }

                case "removePlayer": {
                    removeRemotePlayer(data.id);
                    break;
                }

                case "impact": {
                    const localId = useGameStore.getState().player.networkId;
                    if (data.victimId === localId) {
                        debugLog("multiplayer", "🛡️ Received IMPACT! Applying knockback.");
                        triggerKnockback(
                            {x: data.dir[0], y: data.dir[1], z: data.dir[2]},
                            250 * (data.slideMultiplier || 1)
                        );
                        triggerRipple();
                        if (data.position) {
                            addShockwave(data.position);
                        }
                    } else {
                        useGameStore.getState().triggerRemoteKnockback(data.victimId, data.dir);
                    }
                    break;
                }

                case "pong": {
                    const rtt = Date.now() - data.t;
                    useGameStore.getState().setLatency(rtt);
                    break;
                }

                case "powerUpSpawn": {
                    // Server-authoritative power-up spawn
                    useGameStore.getState().addPowerUp(data.powerUp);
                    break;
                }

                case "powerUpCollected": {
                    // The server removed the coin for everyone. If we are the
                    // collector, record the score/notification; the authoritative
                    // `powerUp` state arrives separately via `setPowerUp`.
                    useGameStore.getState().removePowerUp(data.powerUpId);
                    if (data.collectorId === playerIdRef.current && data.powerUp) {
                        useGameStore.getState().collectPowerUp(data.powerUp.category, data.powerUp.rarity);
                    }
                    break;
                }

                case "setPowerUp": {
                    // Server-confirmed active power-up (with authoritative expiry).
                    useGameStore.getState().setServerPowerUp(data.powerUp ?? null);
                    break;
                }

                default:
                    debugWarn(`[Network Trace] Unknown WS message type: ${data.type}`);
            }
        };

        ws.onerror = (error) => {
            debugError("%c ❌ [Network Trace] WS Error!", "color: #ff4444; font-weight: bold;");
            debugError("   > Error:", error.message);
            setNetworkStatus("ERROR");
        };

        ws.onclose = () => {
            debugLog("multiplayer", "   > WS Connection closed.");
            wsRef.current = null;
            playerIdRef.current = null;
            setWsRef(null);
            setNetworkStatus("OFFLINE");
        };

        // Ping interval for latency measurement
        const pingInterval = setInterval(() => {
            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(encode({type: "ping", t: Date.now()}, {binary: true}));
            }
        }, 2000);

        return () => {
            clearInterval(pingInterval);
            if (wsRef.current) {
                try {
                    wsRef.current.close();
                } catch (e) {
                    debugWarn("Error closing WS connection:", e);
                }
                wsRef.current = null;
                playerIdRef.current = null;
            }
        };
    }, [gameState, updateRemotePlayers, removeRemotePlayer, setNetworkId, setNetworkStatus]);

    // Function to send input to the WS binary server
    // Returns the sequenceId assigned to input packets.
    const sendUpdate = (data) => {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
            if (data.type === "impact") {
                ws.send(encode(data, {binary: true}));
            } else if (data.type === "input") {
                // Tag input with a monotonically increasing sequenceId so the server
                // can reject duplicates and out-of-order inputs (Phase 01).
                const sequenceId = sequenceTracker.current.next();
                ws.send(
                    encode(
                        {
                            type: "input",
                            playerId: playerIdRef.current,
                            ...data,
                            sequenceId,
                        },
                        {binary: true}
                    )
                );
                return sequenceId;
            } else {
                // Legacy position update
                ws.send(encode({type: "pos", ...data}, {binary: true}));
            }
        }
        return undefined;
    };

    return {sendUpdate};
}
