import * as THREE from "three";
import {create} from "zustand";
import {subscribeWithSelector, persist} from "zustand/middleware";
import {LEVELS} from "../data/registries";
import {Logger} from "../utils/Logger";
import {POWERUP_EFFECTS, POWERUP_DURATIONS, POWERUP_DESCRIPTIONS} from "../config/playerConfig";
import {BOT_DIFFICULTY, buildBotRoster} from "../components/Player/botRoster.js";
import {soundManager} from "../utils/SoundManager.js";
import {
    setDebugCategory as setDebugCategoryFn,
    isDebugCategoryEnabled as isDebugCategoryEnabledFn,
} from "../utils/debugLog.js";

// Re-export for backward compatibility with existing imports
export {POWERUP_EFFECTS, POWERUP_DURATIONS, POWERUP_DESCRIPTIONS};

// Shadow quality → shadow map type mapping
const SHADOW_TYPE_MAP = {
    None: null, // shadows disabled
    Low: THREE.BasicShadowMap, // cheapest, hard edges
    Medium: THREE.PCMShadowMap, // moderate, slightly soft
    High: THREE.PCMShadowMap, // smooth soft edges
    Ultra: THREE.PCMShadowMap, // smooth soft edges (higher res)
};

export const getShadowMapType = (shadowQuality) => SHADOW_TYPE_MAP[shadowQuality] ?? THREE.PCMShadowMap;

// Bots present on the arena before any lobby selection (see "spawn from the start").
// Every match runs exactly 3 bots on normal skill — the lobby has no selectors.
const DEFAULT_BOT_COUNT = 3;
const DEFAULT_BOT_DIFFICULTY = BOT_DIFFICULTY.normal;

/**
 * THE MAIN BRAIN (Game Store)
 * Organized into logical sections for clean scaling.
 */
export const useGameStore = create(
    subscribeWithSelector(
        persist(
            (set, get) => ({
                // --- GAME STATE ---
                game: {
                    state: "MENU", // MENU, PLAYING, PAUSED
                    networkStatus: "OFFLINE", // OFFLINE, CONNECTING, ONLINE, ERROR
                    networkId: null,
                    remotePlayers: [],
                    phase: "LOBBY", // LOBBY, PREMATCH, DROP, BATTLE
                    countdown: 0,
                    currentLevel: LEVELS[0].id,
                    startTime: 0,
                    latency: 0,
                    serverTick: 0,
                    desyncCount: 0,
                    timerRemaining: 30, // seconds remaining in current phase
                },

                // --- AUDIO STATE ---
                audio: {
                    masterVolume: 1.0, // 0-1 global master volume (applies to music, SFX, ambient)
                    ambientVolume: 0.25, // 0-1 ambient bed volume (default 1/4)
                    sfxVolume: 1.0, // 0-1 SFX volume (positional one-shots, incl. powerup pickup)
                    musicVolume: 0.7, // 0-1 background music volume
                    reverbWet: 0.25, // 0-1 reverb wet level
                    reverbZone: "outside", // 'outside' | 'inside' | 'edge'
                    occlusionGain: 1.0, // 0-1 occlusion multiplier for ambient bed
                    currentTrack: null, // { id, file, title, artist, bpm, duration } currently playing track
                },

                // --- PLAYER STATE ---
                player: {
                    username: "Guest Player",
                    // Latest world coordinates, mutated in place every frame by
                    // PlayerController. Consumers (e.g. LightFollower) read this from
                    // useFrame, so mutating avoids a React re-render per frame.
                    position: {x: 0, y: 0, z: 0},
                    selectedSkin: "egg", // Default to "egg" skin
                    health: 100,
                    isHiding: false,
                    isGrounded: true,
                    networkId: null,
                    playerAnimations: null, // Shared animation config
                    // Stats for persistence
                    stats: {
                        kills: 0,
                        deaths: 0,
                        wins: 0,
                        gamesPlayed: 0,
                    },
                    unlockedSkins: ["egg", "avo"], // Both skins unlocked by default
                    achievements: [],
                },

                // --- TECHNICAL / INPUT ---
                teleportCount: 0, // Used to trigger player position resets
                respawnCount: 0, // Used to trigger lobby respawn
                mobileInput: {x: 0, y: 0, jump: false, sprint: false, slide: false, dash: false},
                cameraInput: {x: 0, y: 0},
                pendingTeleportTarget: null, // { x, y, z } set by spawnPlayerAtRandomLocation

                // --- MULTIPLAYER ---
                remotePlayers: {}, // { id: { pos, rot, skin, username } }
                wsRef: null, // WebSocket reference for sending messages
                setWsRef: (ws) => set({wsRef: ws}),
                lastServerState: null, // { pos, tick } for local player reconciliation,

                // --- TINCAN STATE ---
                tinCans: {}, // { id: { pos, rot, vel, isGrounded, color, spawnPos } }
                setTinCans: (list) => set({tinCans: list}),
                updateTinCan: (id, state) =>
                    set((s) => {
                        const newTinCans = {...s.tinCans};
                        newTinCans[id] = {...(s.tinCans[id] || {}), ...state};
                        return {tinCans: newTinCans};
                    }),
                removeTinCan: (id) =>
                    set((s) => {
                        const newTinCans = {...s.tinCans};
                        delete newTinCans[id];
                        return {tinCans: newTinCans};
                    }),

                // --- CPU BOTS ---
                // Fixed roster: every match runs 3 bots on normal skill. The lobby has
                // no selectors, so the count and difficulty are constants, not state.
                // Use deterministic seed (0x12345678) to match server's botNameSeed
                // Bot names are persisted across respawns so the same bot keeps its name
                botNames: new Map(
                    buildBotRoster({
                        count: DEFAULT_BOT_COUNT,
                        difficulty: DEFAULT_BOT_DIFFICULTY,
                        seed: 0x12345678,
                    }).map((b) => [b.id, b.name])
                ),
                bots: buildBotRoster({count: DEFAULT_BOT_COUNT, difficulty: DEFAULT_BOT_DIFFICULTY, seed: 0x12345678}),
                botCount: DEFAULT_BOT_COUNT, // always 3
                botDifficulty: DEFAULT_BOT_DIFFICULTY, // always normal
                matchScore: {player: 0, bots: 0}, // drives adaptive bot difficulty

                // --- VISUAL SETTINGS ---
                performancePreset: "High", // Lowest, Low, Medium, High, Ultra, Custom
                settings: {
                    shadowQuality: "High", // None, Low, Medium, High, Ultra
                    skybox: true,
                    bloom: true,
                    vignette: true,
                    grain: false,
                    glitch: false,
                    antialiasing: "FXAA", // None, FXAA, SMAA, TAA
                    ssao: false,
                    lightRays: true,
                    shockwave: true,
                    depthOfField: false,
                    pixelRatio: window.devicePixelRatio || 1,
                    physicsDebug: false,
                    displayFps: false,
                },

                // --- DEBUG CATEGORIES ---
                // Categories that have debug logging enabled (synced with localStorage via debugLog.js)
                debugCategories: new Set(),
                setDebugCategory: (category, enabled) => {
                    setDebugCategoryFn(category, enabled);
                    set((s) => {
                        const next = new Set(s.debugCategories);
                        if (enabled) next.add(category);
                        else next.delete(category);
                        return {debugCategories: next};
                    });
                },
                isDebugCategoryEnabled: (category) => isDebugCategoryEnabledFn(category),

                // --- EFFECTS ---
                dashBlur: false, // radial blur during dash
                playerIsMoving: false, // set by PlayerController each frame
                playerIsDashing: false, // set by PlayerController each frame
                shockwaves: [null, null, null], // Fixed pool of 3 shockwaves
                rippleTimer: 0, // Seconds remaining for impact ripple animation (>0 = active)
                slideImpactTimer: 0, // Seconds remaining for slide impact glitch (>0 = active)
                debugRipple: {
                    enabled: false,
                    worldPosition: {x: 0, y: 0, z: 0},
                    screenPosition: {x: 0, y: 0},
                },
                shockwaveIndex: 0,
                knockbackCount: 0,
                knockbackDir: {x: 0, y: 0, z: 0},
                knockbackForce: 250,
                isStunned: false,
                remoteKnockbacks: {}, // { id: timestamp }

                // --- POWER-UP STATE ---
                powerUp: null, // { category: 'jump'|'speed'|'dash'|'slide', rarity: 'bronze'|'silver'|'gold'|'diamond', expiresAt: number } or null
                powerUps: [], // Server-authoritative power-up coins: [{ id, position, category, rarity }]
                coinCount: 0, // Number of active power-up coins on map (legacy, for UI)

                // --- NOTIFICATION ---
                notification: null, // { category, rarity, id } or null

                // --- ACTIONS ---
                setPendingTeleportTarget: (target) => set({pendingTeleportTarget: target}),
                setDashBlur: (val) => set({dashBlur: val}),
                setPlayerMovement: (moving, dashing) => set({playerIsMoving: moving, playerIsDashing: dashing}),
                setIsStunned: (val) => set({isStunned: val}),
                setRippleDebugPosition: (worldPosition, screenPosition = null) =>
                    set((state) => ({
                        debugRipple: {
                            ...state.debugRipple,
                            worldPosition,
                            screenPosition: screenPosition ?? state.debugRipple.screenPosition,
                        },
                    })),
                setRippleDebugScreenPosition: (screenPosition) =>
                    set((state) => ({
                        debugRipple: {
                            ...state.debugRipple,
                            screenPosition,
                        },
                    })),
                showNotification: (category, rarity) => {
                    const id = Date.now();
                    set({notification: {category, rarity, id}});
                    setTimeout(() => {
                        const current = get().notification;
                        if (current && current.id === id) {
                            set({notification: null});
                        }
                    }, 4000);
                },

                // Game Control
                setGameState: (state) => set((s) => ({game: {...s.game, state}})),
                setMatchPhase: (phase) => set((s) => ({game: {...s.game, phase}})),
                setCountdown: (val) => set((s) => ({game: {...s.game, countdown: val}})),
                setNetworkStatus: (status) => set((s) => ({game: {...s.game, networkStatus: status}})),
                setLatency: (ms) => set((s) => ({game: {...s.game, latency: ms}})),
                setServerTick: (tick) => set((s) => ({game: {...s.game, serverTick: tick}})),
                setTimer: (seconds) => set((s) => ({game: {...s.game, timerRemaining: seconds}})),
                incrementDesyncCount: () => set((s) => ({game: {...s.game, desyncCount: s.game.desyncCount + 1}})),
                resetDesyncCount: () => set((s) => ({game: {...s.game, desyncCount: 0}})),

                startMatchSequence: () => {
                    Logger.info("Match", "Starting battle sequence");
                    set((s) => ({
                        game: {...s.game, phase: "BATTLE", countdown: 0},
                        teleportCount: s.teleportCount + 1,
                    }));
                },

                // Spawn player at random location 15m above arena floor
                spawnPlayerAtRandomLocation: () => {
                    Logger.info("Player", "Spawning player at random location");
                    const store = get();

                    // Generate random position within arena bounds, avoiding platforms
                    const TABLE_HALF = 280;
                    const PLATFORM_ZONES = [
                        {cx: 0, cz: 0, rx: 50, rz: 35}, // Platform 1
                        {cx: 0, cz: -45, rx: 40, rz: 20}, // Platform 2
                        {cx: 0, cz: -22.5, rx: 12, rz: 15}, // Bridge
                    ];
                    const SAFE_DIST = 22;

                    let tx,
                        tz,
                        placed = false;
                    for (let attempt = 0; attempt < 200; attempt++) {
                        tx = (Math.random() - 0.5) * TABLE_HALF * 2;
                        tz = (Math.random() - 0.5) * TABLE_HALF * 2;
                        let inZone = false;
                        for (const z of PLATFORM_ZONES) {
                            if (Math.abs(tx - z.cx) < z.rx && Math.abs(tz - z.cz) < z.rz) {
                                inZone = true;
                                break;
                            }
                        }
                        if (inZone) continue;
                        let tooClose = false;
                        // Check distance from cereal boxes (reuse logic from PlayerController)
                        const seededRandom = (seed) => {
                            let s = seed;
                            return () => {
                                s = (s * 9301 + 49297) % 233280;
                                return s / 233280;
                            };
                        };
                        const rand = seededRandom(42);
                        const cerealPositions = [];
                        for (let i = 0; i < 20; i++) {
                            let bx,
                                bz,
                                valid = false,
                                attempts = 0;
                            while (!valid && attempts < 100) {
                                bx = (rand() - 0.5) * 520;
                                bz = (rand() - 0.5) * 520;
                                attempts++;
                                if (Math.abs(bx) < 45 && bz > -75 && bz < 30) continue;
                                let ok = true;
                                for (const b of cerealPositions) {
                                    if (Math.hypot(bx - b.x, bz - b.z) < 42) {
                                        ok = false;
                                        break;
                                    }
                                }
                                if (ok) valid = true;
                            }
                            if (valid) cerealPositions.push({x: bx, z: bz});
                        }

                        for (const b of cerealPositions) {
                            if (Math.hypot(tx - b.x, tz - b.z) < SAFE_DIST) {
                                tooClose = true;
                                break;
                            }
                        }
                        if (tooClose) continue;
                        placed = true;
                        break;
                    }
                    if (!placed) {
                        tx = 0;
                        tz = 80;
                    } // fallback

                    const ty = 15; // 15 metres above arena floor (spawn 15m above floor)

                    // Trigger teleport via existing mechanism
                    set({teleportCount: store.teleportCount + 1});

                    // Store the target position for useFrame to pick up
                    set({pendingTeleportTarget: {x: tx, y: ty, z: tz}});
                },

                // Player Control
                setPlayerSkin: (skinId) => {
                    Logger.info("Player", `Skin changed to: ${skinId}`);
                    set((s) => ({player: {...s.player, selectedSkin: skinId}}));
                },
                setNetworkId: (id) => set((s) => ({player: {...s.player, networkId: id}})),
                setPlayerAnimations: (anim) => set((s) => ({player: {...s.player, playerAnimations: anim}})),
                setUsername: (name) => set((s) => ({player: {...s.player, username: name}})),
                setIsHiding: (hiding) => set((s) => ({player: {...s.player, isHiding: hiding}})),

                // Publishes the player's world position for per-frame consumers.
                // Mutates the existing object instead of replacing it: the identity
                // stays stable, so no subscribed component re-renders each frame.
                setPlayerPosition: (pos) => {
                    if (!pos) return;
                    const position = get().player.position;
                    if (!position) return;
                    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) return;
                    position.x = pos.x;
                    position.y = pos.y;
                    position.z = pos.z;
                },

                // --- AUDIO ACTIONS ---
                setMasterVolume: (vol) => {
                    const clamped = Math.max(0, Math.min(1, Number(vol) || 0));
                    set((s) => ({audio: {...s.audio, masterVolume: clamped}}));
                    try {
                        soundManager?.setMasterVolume?.(clamped);
                    } catch {}
                },
                setAmbientVolume: (vol) => {
                    const clamped = Math.max(0, Math.min(1, Number(vol) || 0));
                    set((s) => ({audio: {...s.audio, ambientVolume: clamped}}));
                    try {
                        soundManager?.setAmbientVolume?.(clamped);
                    } catch {}
                },
                setMusicVolume: (vol) => {
                    const clamped = Math.max(0, Math.min(1, Number(vol) || 0));
                    set((s) => ({audio: {...s.audio, musicVolume: clamped}}));
                    // Push to SoundManager immediately so the music respects the slider live.
                    try {
                        soundManager?.setMusicVolume?.(clamped);
                    } catch {}
                },
                setSfxVolume: (vol) => {
                    const clamped = Math.max(0, Math.min(1, Number(vol) || 0));
                    set((s) => ({audio: {...s.audio, sfxVolume: clamped}}));
                    try {
                        soundManager?.setSfxVolume?.(clamped);
                    } catch {}
                },
                setCurrentTrack: (track) => set((s) => ({audio: {...s.audio, currentTrack: track}})),

                damagePlayer: (amount) => {
                    const newHealth = Math.max(0, get().player.health - amount);
                    set((s) => ({player: {...s.player, health: newHealth}}));

                    if (newHealth <= 0) {
                        Logger.info("Player", "Player died — returning to lobby");
                        set((s) => ({
                            game: {...s.game, phase: "LOBBY"},
                            player: {
                                ...s.player,
                                health: 100,
                                stats: {...s.player.stats, deaths: s.player.stats.deaths + 1},
                            },
                            respawnCount: s.respawnCount + 1,
                        }));
                    }
                },

                healPlayer: (amount) => {
                    const newHealth = Math.min(100, get().player.health + amount);
                    set((s) => ({player: {...s.player, health: newHealth}}));
                },

                // Multiplayer Sync
                updateRemotePlayers: (list) => {
                    if (!list || !Array.isArray(list)) return;
                    const remotePlayers = {};
                    const localId = get().player.networkId;
                    let lastServerState = null;

                    list.forEach((p) => {
                        if (p.id !== localId) {
                            remotePlayers[p.id] = p;
                        } else {
                            // Capture our own state for reconciliation
                            lastServerState = {
                                pos: p.pos,
                                tick: p.tick,
                                vel: p.vel,
                                lastProcessedSeq: p.lastProcessedSeq, // Phase 04: sequenceId of last processed input
                            };
                        }
                    });

                    set({remotePlayers, lastServerState});
                },
                removeRemotePlayer: (id) =>
                    set((s) => {
                        const newPlayers = {...s.remotePlayers};
                        delete newPlayers[id];
                        return {remotePlayers: newPlayers};
                    }),

                // --- CPU BOT ACTIONS ---
                // Locked: every match runs 3 bots on normal skill. The setters are kept
                // as no-ops so old callers/tests don't crash — they always rebuild the
                // fixed roster.
                // Use deterministic seed (0x12345678) to match server's botNameSeed
                setBotCount: () =>
                    set(() => ({
                        botCount: DEFAULT_BOT_COUNT,
                        bots: buildBotRoster({
                            count: DEFAULT_BOT_COUNT,
                            difficulty: DEFAULT_BOT_DIFFICULTY,
                            seed: 0x12345678,
                        }),
                    })),
                setBotDifficulty: () =>
                    set(() => ({
                        botDifficulty: DEFAULT_BOT_DIFFICULTY,
                        bots: buildBotRoster({
                            count: DEFAULT_BOT_COUNT,
                            difficulty: DEFAULT_BOT_DIFFICULTY,
                            seed: 0x12345678,
                        }),
                    })),
                addMatchScore: (side, amount = 1) =>
                    set((s) => ({
                        matchScore: {
                            ...s.matchScore,
                            [side]: Math.max(0, (s.matchScore[side] || 0) + amount),
                        },
                    })),
                resetMatchScore: () => set({matchScore: {player: 0, bots: 0}}),

                // System
                triggerWorldReset: () => set({teleportCount: get().teleportCount + 1}),
                setTeleportCount: (count) => set({teleportCount: count}),
                respawnToLobby: () =>
                    set((s) => ({
                        game: {...s.game, phase: "LOBBY"},
                        player: {...s.player, health: 100},
                        respawnCount: s.respawnCount + 1,
                    })),
                setMobileInput: (input) => set({mobileInput: {...get().mobileInput, ...input}}),
                setCameraInput: (input) => set({cameraInput: {...get().cameraInput, ...input}}),
                setSetting: (key, value) =>
                    set((s) => ({
                        settings: {...s.settings, [key]: value},
                        performancePreset: "Custom",
                    })),
                setPerformancePreset: (preset) =>
                    set((s) => {
                        if (preset === "Custom") return {performancePreset: preset};

                        const PRESETS = {
                            Lowest: {
                                shadowQuality: "None",
                                skybox: true,
                                bloom: false,
                                vignette: false,
                                grain: false,
                                glitch: false,
                                antialiasing: "None",
                                ssao: false,
                                lightRays: false,
                                shockwave: false,
                                depthOfField: false,
                                physicsDebug: false,
                            },
                            Low: {
                                shadowQuality: "Low",
                                skybox: true,
                                bloom: false,
                                vignette: false,
                                grain: false,
                                glitch: false,
                                antialiasing: "FXAA",
                                ssao: false,
                                lightRays: true,
                                shockwave: true,
                                depthOfField: false,
                                physicsDebug: false,
                            },
                            Medium: {
                                shadowQuality: "Medium",
                                skybox: true,
                                bloom: true,
                                vignette: true,
                                grain: false,
                                glitch: false,
                                antialiasing: "FXAA",
                                ssao: false,
                                lightRays: true,
                                shockwave: true,
                                depthOfField: false,
                                physicsDebug: false,
                            },
                            High: {
                                shadowQuality: "High",
                                skybox: true,
                                bloom: true,
                                vignette: true,
                                grain: true,
                                glitch: false,
                                antialiasing: "SMAA",
                                ssao: false,
                                lightRays: true,
                                shockwave: true,
                                depthOfField: true,
                                physicsDebug: false,
                            },
                            Ultra: {
                                shadowQuality: "Ultra",
                                skybox: true,
                                bloom: true,
                                vignette: true,
                                grain: true,
                                glitch: false,
                                antialiasing: "TAA",
                                ssao: true,
                                lightRays: true,
                                shockwave: true,
                                depthOfField: true,
                                physicsDebug: false,
                            },
                        };

                        return {
                            performancePreset: preset,
                            settings: {...s.settings, ...PRESETS[preset]},
                        };
                    }),

                // Persistence (Achievements)
                unlockAchievement: (id) => {
                    if (!get().player.achievements.includes(id)) {
                        set((s) => ({
                            player: {...s.player, achievements: [...s.player.achievements, id]},
                        }));
                    }
                },

                // Effects Management
                triggerRipple: (duration = 0.8) => {
                    set({rippleTimer: duration});
                },
                setRippleTimer: (val) => set({rippleTimer: Math.max(0, val)}),
                setSlideImpactTimer: (val) => set({slideImpactTimer: Math.max(0, val)}),
                triggerSlideImpact: (duration = 0.4) => {
                    set({slideImpactTimer: duration});
                },
                addShockwave: (position, intensity = 1.0) => {
                    const id = Math.random().toString(36).substr(2, 9);
                    set((s) => {
                        const nextIdx = (s.shockwaveIndex + 1) % 3;
                        const newShockwaves = [...s.shockwaves];
                        newShockwaves[nextIdx] = {id, position, intensity};
                        return {shockwaves: newShockwaves, shockwaveIndex: nextIdx};
                    });
                },
                clearShockwaveSlot: (index) =>
                    set((s) => {
                        const newShockwaves = [...s.shockwaves];
                        newShockwaves[index] = null;
                        return {shockwaves: newShockwaves};
                    }),

                triggerKnockback: (direction, force = 250) => {
                    set((s) => ({
                        knockbackCount: s.knockbackCount + 1,
                        knockbackDir: direction,
                        knockbackForce: force,
                    }));
                },

                triggerRemoteKnockback: (id, direction) => {
                    set((s) => ({
                        remoteKnockbacks: {
                            ...s.remoteKnockbacks,
                            [id]: {t: Date.now(), dir: direction},
                        },
                    }));
                },

                // --- POWER-UP ACTIONS ---
                collectPowerUp: (category, rarity) => {
                    set({
                        powerUp: {
                            category,
                            rarity,
                            expiresAt: Date.now() + (POWERUP_DURATIONS[rarity] || 120) * 1000,
                        },
                    });
                    // Collecting a power-up counts as a point for the human, which nudges the
                    // CPU bots' adaptive difficulty upward while the player is ahead.
                    get().addMatchScore("player", 1);
                    get().showNotification(category, rarity);
                    // Play powerup pickup sound
                    try {
                        soundManager?.playGlobal?.("powerup", 0.7);
                    } catch {}
                },

                clearPowerUp: () => set({powerUp: null}),

                // Server-authoritative power-up state. The server owns both the
                // coin list and the collector's active power-up; these setters
                // are how snapshots/messages land in the store.
                setPowerUps: (powerUps) => set({powerUps}),
                setServerPowerUp: (powerUp) => set({powerUp}),

                // Server-authoritative power-up management
                addPowerUp: (powerUp) =>
                    set((s) => ({
                        powerUps: [...s.powerUps, powerUp],
                        coinCount: s.coinCount + 1,
                    })),
                removePowerUp: (powerUpId) =>
                    set((s) => ({
                        powerUps: s.powerUps.filter((p) => p.id !== powerUpId),
                        coinCount: Math.max(0, s.coinCount - 1),
                    })),
                clearPowerUps: () => set({powerUps: [], coinCount: 0}),

                // Coin count management (legacy)
                incrementCoinCount: () => set((s) => ({coinCount: s.coinCount + 1})),
                decrementCoinCount: () => set((s) => ({coinCount: Math.max(0, s.coinCount - 1)})),
            }),
            {
                name: "food-frenzy-data",
                version: 1,
                // Persistence Strategy: Only save player progress and settings
                partialize: (state) => ({
                    saveVersion: 1,
                    player: {
                        username: state.player.username,
                        unlockedSkins: state.player.unlockedSkins,
                        stats: state.player.stats,
                        achievements: state.player.achievements,
                    },
                    settings: state.settings,
                    performancePreset: state.performancePreset,
                    // Persist debug categories so they're remembered across reloads
                    debugCategories: [...state.debugCategories],
                    // Persist audio volume settings so they're remembered across reloads
                    audio: {
                        masterVolume: state.audio.masterVolume,
                        ambientVolume: state.audio.ambientVolume,
                        sfxVolume: state.audio.sfxVolume,
                        musicVolume: state.audio.musicVolume,
                    },
                }),
                // Apply persisted audio volumes to SoundManager on rehydration
                onRehydrate: () => (state) => {
                    if (!state) return;
                    // Re-initialize player.position (not persisted) so LightFollower
                    // can track the player from the first frame after reload.
                    if (state.player && !state.player.position) {
                        state.player.position = {x: 0, y: 0, z: 0};
                    }
                    // The persisted `player` object replaces the initial one wholesale
                    // (shallow merge), dropping the non-persisted selectedSkin. Restore
                    // the default so the local player spawns as "egg" instead of
                    // undefined (which silently fell back to default bump presets).
                    if (state.player && !state.player.selectedSkin) {
                        state.player.selectedSkin = "egg";
                    }
                    try {
                        soundManager?.setMasterVolume?.(state.audio.masterVolume);
                        soundManager?.setAmbientVolume?.(state.audio.ambientVolume);
                        soundManager?.setSfxVolume?.(state.audio.sfxVolume);
                        soundManager?.setMusicVolume?.(state.audio.musicVolume);
                    } catch {}
                },
                // When we change the save format, bump `version` above and add
                // a case here to convert old data into the new shape.
                migrate: (savedState, _version) => {
                    // version 0 → 1: no changes needed, this is the first version
                    return savedState;
                },
            }
        )
    )
);
