import * as THREE from "three";
import {debugLog, debugWarn} from "./debugLog";
import {getTrackUrl} from "../data/tracks";

const AUDIO_VARIATION = 0.2;
const MAX_INSTANCES = 24;
// Cap for the lifecycle-debug bookkeeping map so long sessions cannot grow it
// without bound. Live (non-detached) nodes are never pruned.
const MAX_DEBUG_NODES = 200;

// Base multiplier for music volume so the slider max (1.0) doesn't blast
// full gain — matches the amb-bed pattern (slider * base multiplier).
const MUSIC_BASE_MULTIPLIER = 0.15;

function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
}

function clampVolume(v, fallback = 0.5) {
    if (!Number.isFinite(v)) return fallback;
    if (v < 0) return 0;
    if (v > 1) return 1;
    return v;
}

// Reused scratch object — never allocate in per-frame audio paths.
const _scratchVec = new THREE.Vector3();

function nowMs() {
    try {
        return typeof performance !== "undefined" ? performance.now() : Date.now();
    } catch {
        return Date.now();
    }
}

// Deferred scene-graph detach queue. NEVER call parent.remove() from inside
// updateMatrixWorld / render traversal: three iterates the live children array
// with a cached length, so a mid-traversal splice makes children[i] undefined
// and crashes with "Cannot read properties of undefined (reading
// 'updateMatrixWorld')". Queue the detach and flush it in a microtask (or next
// useFrame), outside the traversal.
const _pendingDetach = [];
let _detachScheduled = false;
// Optional hook so the SoundManager can record lifecycle transitions that
// happen outside its methods (e.g. a stop triggered by the panner guard).
let _lifecycleHook = null;
function scheduleDetach(sound) {
    if (!sound) return;
    if (sound.__detachQueued) return;
    sound.__detachQueued = true;
    try {
        if (sound.isPlaying) sound.stop();
    } catch {}
    try {
        sound.__smStopped = true;
    } catch {}
    try {
        if (_lifecycleHook) _lifecycleHook(sound, "stopped");
    } catch {}
    _pendingDetach.push(sound);
    if (!_detachScheduled) {
        _detachScheduled = true;
        const flush = () => {
            _detachScheduled = false;
            while (_pendingDetach.length) {
                const s = _pendingDetach.pop();
                try {
                    if (s.parent) s.parent.remove(s);
                } catch {}
                try {
                    if (s.isPlaying) s.stop();
                } catch {}
                try {
                    if (s.disconnect) s.disconnect();
                } catch {}
                try {
                    if (_lifecycleHook) _lifecycleHook(s, "detached");
                } catch {}
                s.__detachQueued = false;
            }
        };
        if (typeof queueMicrotask === "function") queueMicrotask(flush);
        else setTimeout(flush, 0);
    }
}

// three's Audio.prototype.onEnded resets `isPlaying` and `_progress`. Because
// we override `onEnded` per instance, we MUST chain to the base implementation:
// three binds `source.onended = this.onEnded.bind(this)` at play() time, so the
// prototype method is bypassed and `isPlaying` would stay true forever.
const _baseOnEnded = THREE.Audio.prototype.onEnded;
function runBaseOnEnded(sound) {
    try {
        _baseOnEnded.call(sound);
    } catch {}
}

function matrixWorldPositionFinite(obj) {
    try {
        if (!obj || !obj.matrixWorld) return false;
        _scratchVec.setFromMatrixPosition(obj.matrixWorld);
        return Number.isFinite(_scratchVec.x) && Number.isFinite(_scratchVec.y) && Number.isFinite(_scratchVec.z);
    } catch {
        return false;
    }
}

function isFiniteMatrix4(matrix) {
    if (!matrix || !Array.isArray(matrix.elements) || matrix.elements.length !== 16) return false;
    for (let i = 0; i < 16; i++) {
        if (!Number.isFinite(matrix.elements[i])) return false;
    }
    return true;
}

// three's AudioListener writes its world transform into Web Audio AudioParams
// every frame via linearRampToValueAtTime. If the camera (its parent) ever holds
// a NaN/Infinity transform, that throws an uncaught TypeError every frame. Skip
// the update instead, and let the camera-side recovery fix the transform.
function listenerGraphFinite(listener) {
    if (!isFiniteMatrix4(listener.matrix)) return false;
    let node = listener.parent;
    while (node) {
        if (node.matrixAutoUpdate) node.updateMatrix();
        if (!isFiniteMatrix4(node.matrix)) return false;
        if (node.matrixWorld && !isFiniteMatrix4(node.matrixWorld)) return false;
        node = node.parent;
    }
    return true;
}

export function installAudioListenerGuard(listener) {
    if (!listener || listener.__smGuarded) return;
    const baseUpdate = listener.updateMatrixWorld.bind(listener);
    listener.__smGuarded = true;
    listener.updateMatrixWorld = function (force) {
        try {
            if (this.matrixAutoUpdate) this.updateMatrix();
            if (!listenerGraphFinite(this)) {
                debugWarn("[Sound] Skipping AudioListener update: non-finite camera/listener transform");
                return;
            }
            if (!Number.isFinite(this.context?.currentTime) || !Number.isFinite(this.timeDelta)) {
                debugWarn("[Sound] Skipping AudioListener update: non-finite audio time");
                return;
            }
        } catch {}
        return baseUpdate(force);
    };
}

// Mirrors three's PositionalAudio.updateMatrixWorld (three 0.183.2) but checks
// the current world matrix and audio time before writing AudioParams. The stock
// method calls super.updateMatrixWorld() first and then ramps from the *current*
// matrix, so guarding this.matrixWorld beforehand inspects a stale frame. This
// replaces the prototype method (and is also attached per-instance) so ambient
// beds and SFX are both covered.
const _paPosition = new THREE.Vector3();
const _paQuaternion = new THREE.Quaternion();
const _paScale = new THREE.Vector3();
const _paOrientation = new THREE.Vector3();

function guardedPositionalAudioUpdate(force) {
    THREE.Object3D.prototype.updateMatrixWorld.call(this, force);

    if (this.hasPlaybackControl === true && this.isPlaying === false) return;

    this.matrixWorld.decompose(_paPosition, _paQuaternion, _paScale);
    _paOrientation.set(0, 0, 1).applyQuaternion(_paQuaternion);

    const panner = this.panner;
    if (!panner) return;

    const endTime = this.context?.currentTime + this.listener?.timeDelta;
    const finite =
        Number.isFinite(_paPosition.x) &&
        Number.isFinite(_paPosition.y) &&
        Number.isFinite(_paPosition.z) &&
        Number.isFinite(_paOrientation.x) &&
        Number.isFinite(_paOrientation.y) &&
        Number.isFinite(_paOrientation.z) &&
        Number.isFinite(endTime);

    if (!finite) {
        // Never write NaN/Infinity into AudioParams. If this object's own local
        // transform is corrupt, detach it; a corrupt parent (e.g. the camera)
        // only freezes this sound until the parent recovers.
        if (!isFiniteMatrix4(this.matrix)) {
            try {
                if (this.isPlaying) this.stop();
            } catch {}
            scheduleDetach(this);
        }
        return;
    }

    if (panner.positionX) {
        panner.positionX.linearRampToValueAtTime(_paPosition.x, endTime);
        panner.positionY.linearRampToValueAtTime(_paPosition.y, endTime);
        panner.positionZ.linearRampToValueAtTime(_paPosition.z, endTime);
        panner.orientationX.linearRampToValueAtTime(_paOrientation.x, endTime);
        panner.orientationY.linearRampToValueAtTime(_paOrientation.y, endTime);
        panner.orientationZ.linearRampToValueAtTime(_paOrientation.z, endTime);
    } else {
        panner.setPosition(_paPosition.x, _paPosition.y, _paPosition.z);
        panner.setOrientation(_paOrientation.x, _paOrientation.y, _paOrientation.z);
    }
}

export function installPositionalAudioGuard(sound) {
    const proto = THREE.PositionalAudio.prototype;
    if (proto && !proto.__smGuardedPositional) {
        proto.__smGuardedPositional = true;
        proto.updateMatrixWorld = guardedPositionalAudioUpdate;
    }
    if (sound) {
        sound.__smGuarded = true;
        sound.updateMatrixWorld = guardedPositionalAudioUpdate;
    }
    return sound;
}

function applyRandomVariation(sound, buffer, loop) {
    try {
        // Never apply random detune to looping sounds (walk/run loops).
        // A constant random pitch shift on a loop makes the velocity-based
        // playbackRate set by setPlaybackRate() inconsistent — footsteps
        // sometimes match movement speed, sometimes don't. Looping sounds
        // get their speed purely from setPlaybackRate().
        if (!loop) {
            const pitchFactor = 1 + (Math.random() * 2 - 1) * AUDIO_VARIATION;
            const detune = 1200 * Math.log2(Math.max(0.0001, pitchFactor));
            if (Number.isFinite(detune)) {
                try {
                    sound.setDetune(detune);
                } catch {}
            }
        }

        // Audio.duration caps total playback, so leave looping sounds unbounded.
        if (!loop && buffer && Number.isFinite(buffer.duration) && buffer.duration > 0) {
            const durationFactor = 1 + (Math.random() * 2 - 1) * AUDIO_VARIATION;
            const d = buffer.duration * durationFactor;
            if (Number.isFinite(d) && d > 0) {
                try {
                    sound.duration = d;
                } catch {}
            }
        }
    } catch {
        /* never let variation break playback */
    }
}

class SoundManager {
    // Manages loading and playing spatial audio using Three.js PositionalAudio.
    // Uses exponential distance model with maxDistance=50 for realistic falloff.
    // All positional sounds attach to visualRef (not rigidRef) for stable panning.
    // Volume = speed/15 for slide hits, relativeImpactSpeed/15 for other hits, capped at 1.
    // 300ms cooldown prevents rapid-fire triggering on non-slide collisions.
    // Dynamic labels: "hard" (>0.5 vol), "medium" (>0.2 vol), "gentle" (<=0.2 vol).

    constructor() {
        this.listener = null;
        this.camera = null; // Camera the ambient bed attaches to
        this.audioLoader = new THREE.AudioLoader();
        this.sounds = new Map(); // Buffer Cache
        this.instances = new Set(); // Active sounds
        this.masterGain = null; // Master SFX gain (not used for connect; volume multiplier instead)
        this.masterVolume = 1.0; // Global SFX multiplier (0-1)
        this._musicSliderVolume = 0.7; // Raw music slider value (pre-master)
        this._ambientSliderVolume = 0.25; // Raw ambient slider value (pre-master)
        this.sfxVolume = 0.25; // SFX volume (positional one-shots incl. powerup pickup)
        // --- Music (streaming via <audio> + MediaElementAudioSource) ---
        this.musicGain = null; // GainNode for music volume control
        this.musicVolume = 0.7; // Music volume (0-1)
        this.currentMusicElement = null; // Current <audio> element
        this.nextMusicElement = null; // Next <audio> element for crossfade
        this.currentMusicSource = null; // MediaElementAudioSource for current
        this.nextMusicSource = null; // MediaElementAudioSource for next
        this.musicCrossfadeTimer = null; // Timer for crossfade
        // --- Reverb (native ConvolverNode send/return) ---
        this.reverb = null; // ConvolverNode
        this.reverbGain = null; // GainNode (wet level)
        this.reverbSend = null; // GainNode (send amount)
        this.reverbEnabled = true;
        this.reverbWet = 0.25; // 25% wet by default
        // --- Ambient bed ---
        this.ambientBed = null; // Currently playing looping bed (primary)
        this.ambientBedB = null; // Secondary bed for seamless crossfade looping
        this.occlusionGain = 1; // Occlusion multiplier for ambient bed [0,1]
        this._ambientTargetVolume = 0.25; // Live ambient bed volume target (slider * multiplier * master)
        this._reverbZone = "outside"; // Current reverb zone
        // AUDIO LIFECYCLE DEBUG: per-node bookkeeping for post-crash inspection.
        this._debugMeta = new Map();
        this._debugCounter = 0;
        // Route deferred-detach lifecycle events into the debug metadata so a
        // snapshot reflects real stop/detach state instead of guesses.
        _lifecycleHook = (sound, event) => {
            try {
                if (event === "stopped") this._debugMarkStopped(sound);
                else if (event === "detached") {
                    // A detached node is no longer live: drop it from `instances` so the
                    // set cannot grow unboundedly. Without this, sounds stopped by the
                    // NaN guard / eviction path stayed tracked forever and the
                    // MAX_INSTANCES cap started force-killing unrelated live sounds.
                    try {
                        this.instances.delete(sound);
                    } catch {}
                    this._debugUnregister(sound, "detached");
                }
            } catch {}
        };
    }

    // Initialize with a camera's listener.
    // NOTE: never resets masterVolume — init() can re-fire when the camera object
    // identity changes, and wiping a user-set volume there is bug P1-#5.
    init(camera) {
        try {
            if (this.listener) {
                // Re-parent surviving listener if the camera instance changed.
                // P0-#2: the old code called this.listener.parent.remove(this.listener)
                // inline — init() can run from a useFrame, so that splice could land
                // mid-traversal. Defer both halves of the re-parent.
                try {
                    if (camera && camera !== this.listener.parent && typeof camera.add === "function") {
                        const oldParent = this.listener.parent;
                        const listener = this.listener;
                        const flush = () => {
                            try {
                                if (oldParent) oldParent.remove(listener);
                            } catch {}
                            try {
                                if (listener.parent !== camera) camera.add(listener);
                            } catch {}
                        };
                        if (typeof queueMicrotask === "function") queueMicrotask(flush);
                        else setTimeout(flush, 0);
                    }
                } catch {}
                return;
            }
            if (!camera || typeof camera.add !== "function") return;
            this.listener = new THREE.AudioListener();
            this.camera = camera;
            camera.add(this.listener);
            installAudioListenerGuard(this.listener);
            installPositionalAudioGuard();
            // Resume AudioContext after user interaction (browser policy)
            try {
                if (this.listener.context && this.listener.context.state === "suspended") {
                    this.listener.context.resume().catch(() => {});
                }
            } catch {}

            this.masterGain = null; // Not used for connect (THREE.Audio.connect expects Audio nodes)
            // masterVolume keeps its constructor default (1.0) — never reset here.
            this._initReverb();
            this._initMusic();
        } catch (e) {
            debugWarn("[Sound] init failed", e);
        }
    }

    // --- REVERB -----------------------------------------------------------
    // Native Web Audio ConvolverNode send/return. Zero dependencies, works in
    // all modern browsers, and integrates directly with THREE.Audio / PositionalAudio
    // (which are standard AudioNodes).
    _initReverb() {
        const ctx = this.listener?.context;
        if (!ctx || this.reverb) return;
        try {
            this.reverb = ctx.createConvolver();
            this.reverb.buffer = generateImpulseResponse(ctx, 0.5, 3.0);

            this.reverbGain = ctx.createGain();
            this.reverbGain.gain.value = this.reverbWet;

            this.reverbSend = ctx.createGain();
            this.reverbSend.gain.value = 1.0;

            this.reverb.connect(this.reverbGain);
            this.reverbGain.connect(ctx.destination);
        } catch (e) {
            debugWarn("[Sound] Reverb init failed", e);
        }
    }

    // --- MUSIC (streaming) -------------------------------------------------
    // Uses <audio> element + MediaElementAudioSource for true streaming (no full decode).
    // Two elements for crossfade: current + next. Volume controlled via musicGain.
    _initMusic() {
        const ctx = this.listener?.context;
        if (!ctx || this.musicGain) return;
        try {
            this.musicGain = ctx.createGain();
            this.musicGain.gain.value = this.musicVolume;
            this.musicGain.connect(ctx.destination);
        } catch (e) {
            debugWarn("[Sound] Music init failed", e);
        }
    }

    // Smooth volume ramp to avoid zipper noise
    // Applies MUSIC_BASE_MULTIPLIER (0.15) so slider max = 15% of full gain,
    // matching the amb-bed pattern (slider * base multiplier).
    setMusicVolume(vol) {
        // Keep the raw slider value so setMasterVolume can re-apply after a
        // master change without losing the user's music-level setting.
        this._musicSliderVolume = Number(vol);
        const v =
            Math.max(0, Math.min(1, Number(vol) || 0)) * MUSIC_BASE_MULTIPLIER * clampVolume(this.masterVolume, 1.0);
        this.musicVolume = v;
        if (this.musicGain && this.listener?.context) {
            const now = this.listener.context.currentTime;
            this.musicGain.gain.cancelScheduledValues(now);
            // Guard against NaN to prevent linearRampToValueAtTime errors
            const safeV = Number.isFinite(v) ? v : 0;
            this.musicGain.gain.linearRampToValueAtTime(safeV, now + 0.05); // 50ms ramp
        }
    }

    // Play a music track (track object from manifest: { id, file, title, artist, ... })
    playMusic(track) {
        if (!this.listener || !this.musicGain) return;
        const ctx = this.listener.context;
        if (!ctx) return;

        // Stop any existing music
        this.stopMusic();

        // Create <audio> element for streaming
        const audio = new Audio();
        audio.src = getTrackUrl(track.file);
        audio.loop = true;
        audio.crossOrigin = "anonymous";
        audio.preload = "auto";

        // Connect via MediaElementAudioSource
        const source = ctx.createMediaElementSource(audio);
        source.connect(this.musicGain);

        this.currentMusicElement = audio;
        this.currentMusicSource = source;

        // Resume context if suspended (autoplay policy)
        if (ctx.state === "suspended") {
            ctx.resume().catch(() => {});
        }

        // Play
        audio.play().catch((e) => {
            debugWarn("[Sound] Music play failed (autoplay policy?)", e);
        });
    }

    // Crossfade to next track. Uses the Web Audio API GainNode for the
    // crossfade ramp (zipper-noise-safe) rather than toggling <audio>.volume,
    // and swaps the current/next references AFTER the old element is released
    // so the swap never sees a nulled-out next element.
    crossfadeTo(nextTrack, duration = 3000) {
        if (!this.listener || !this.musicGain) return;
        const ctx = this.listener.context;
        if (!ctx) return;

        // Snapshot the outgoing element/source before building the incoming one.
        const outgoingElement = this.currentMusicElement;
        const outgoingSource = this.currentMusicSource;

        // Create next <audio> element
        const nextAudio = new Audio();
        nextAudio.src = getTrackUrl(nextTrack.file);
        nextAudio.loop = true;
        nextAudio.crossOrigin = "anonymous";
        nextAudio.preload = "auto";

        const nextSource = ctx.createMediaElementSource(nextAudio);
        nextSource.connect(this.musicGain);

        this.nextMusicElement = nextAudio;
        this.nextMusicSource = nextSource;

        // Start next track at volume 0
        nextAudio.volume = 0;
        nextAudio.play().catch((e) => {
            debugWarn("[Sound] Next music play failed", e);
        });

        // Crossfade: ramp current down, next up
        const steps = 60; // ~60fps
        const stepTime = duration / steps;
        let step = 0;

        const fade = () => {
            step++;
            const t = step / steps;
            if (outgoingElement) {
                outgoingElement.volume = 1 - t;
            }
            if (this.nextMusicElement) {
                this.nextMusicElement.volume = t;
            }
            if (t < 1) {
                this.musicCrossfadeTimer = setTimeout(fade, stepTime);
            } else {
                // Crossfade complete: release the OLD outgoing element first,
                // then promote next -> current. Calling stopMusic() here used to
                // null this.nextMusicElement/source BEFORE the swap lines ran,
                // leaving currentMusicElement = null (music died on every track
                // change). Detach the outgoing element directly instead.
                this._releaseMusicElement(outgoingElement, outgoingSource);
                this.currentMusicElement = this.nextMusicElement;
                this.currentMusicSource = this.nextMusicSource;
                this.nextMusicElement = null;
                this.nextMusicSource = null;
                this.musicCrossfadeTimer = null;
            }
        };

        fade();
    }

    // Detach a single <audio> + MediaElementAudioSource without touching the
    // current/next bookkeeping. Used by crossfadeTo to release the OUTGOING
    // element mid-crossfade without nuking the incoming one.
    _releaseMusicElement(element, source) {
        if (!element && !source) return;
        if (element) {
            try {
                element.pause();
                element.src = "";
                element.load();
            } catch {}
        }
        if (source) {
            try {
                source.disconnect();
            } catch {}
        }
    }

    // Stop current music and clean up
    stopMusic() {
        if (this.musicCrossfadeTimer) {
            clearTimeout(this.musicCrossfadeTimer);
            this.musicCrossfadeTimer = null;
        }
        if (this.currentMusicElement) {
            try {
                this.currentMusicElement.pause();
                this.currentMusicElement.src = "";
                this.currentMusicElement.load();
            } catch {}
            this.currentMusicElement = null;
        }
        if (this.currentMusicSource) {
            try {
                this.currentMusicSource.disconnect();
            } catch {}
            this.currentMusicSource = null;
        }
        if (this.nextMusicElement) {
            try {
                this.nextMusicElement.pause();
                this.nextMusicElement.src = "";
                this.nextMusicElement.load();
            } catch {}
            this.nextMusicElement = null;
        }
        if (this.nextMusicSource) {
            try {
                this.nextMusicSource.disconnect();
            } catch {}
            this.nextMusicSource = null;
        }
    }

    setReverb(enabled) {
        this.reverbEnabled = !!enabled;
    }

    setReverbWet(value) {
        const v = Math.max(0, Math.min(1, Number(value) || 0));
        this.reverbWet = v;
        // Compose masterVolume so the master slider silences the reverb tail too.
        // Without this the wet path (reverb → reverbGain → destination) bypasses
        // masterVolume entirely — turning the master down left the echo audible.
        if (this.reverbGain) this.reverbGain.gain.value = v * clampVolume(this.masterVolume, 1.0);
    }

    // --- AMBIENT BED -------------------------------------------------------
    // Looping ambient bed attached to the camera (follows the player).
    // Uses a large refDistance so it's audible everywhere, with volume
    // --- AMBIENT BED (seamless dual-bed crossfade) ---------------------------------
    // Looping ambient bed attached to the camera (follows the player).
    // Uses two PositionalAudio instances with built-in loop, crossfading between
    // them to eliminate the OGG/Vorbis encoder-delay stall at the loop point.
    // Both beds loop continuously; we alternate which one is audible via volume
    // crossfade so there is never an audible gap.
    playAmbientBed(name, volume = 0.25) {
        if (!this.listener || !this.sounds.has(name)) return null;
        const buffer = this.sounds.get(name);
        if (!buffer) return null;
        if (!this.camera) return null;

        // Ambient bed volume is controlled by the caller (slider * multiplier).
        // No internal cap — the caller applies the multiplier. The composed
        // target is stored on `this._ambientTargetVolume` so setAmbientVolume()
        // can re-apply it live without rebuilding the crossfade graph.
        const safeVolume = clampVolume(volume, 0.5) * clampVolume(this.masterVolume, 1.0);
        if (!Number.isFinite(safeVolume)) return null;
        this._ambientTargetVolume = safeVolume;

        const duration = Number.isFinite(buffer.duration) && buffer.duration > 0 ? buffer.duration : 15;
        const crossfadeTime = 4.0; // seconds to crossfade between beds (longer overlap for OGG gapless)

        // Stop any existing ambient beds
        if (this.ambientBed) this.releaseAmbientBed(this.ambientBed);
        if (this.ambientBedB) this.releaseAmbientBed(this.ambientBedB);

        // Create both beds with built-in loop enabled
        const bedA = this._createAmbientBedInstance(name, buffer, safeVolume, 1.0);
        const bedB = this._createAmbientBedInstance(name, buffer, safeVolume, 0.0);

        this.camera.add(bedA);
        this.camera.add(bedB);

        // Start bed A immediately (bedB starts at volume 0, will be faded in)
        if (this.ensureRunning() && !bedA.isPlaying) {
            try {
                bedA.play();
            } catch {}
        }

        // Timer-based crossfade: every (duration - crossfadeTime) seconds,
        // fade from the current bed to the other bed over crossfadeTime seconds.
        let active = "A";
        let fadeTimer = null;

        const startCrossfade = () => {
            const current = active === "A" ? bedA : bedB;
            const other = active === "A" ? bedB : bedA;

            // Ensure the other bed is playing (it loops, so start once)
            if (this.ensureRunning() && !other.isPlaying) {
                try {
                    other.play();
                } catch {}
            }

            // Crossfade over crossfadeTime seconds
            const fadeSteps = Math.ceil(crossfadeTime * 60); // ~60fps
            let step = 0;
            fadeTimer = setInterval(() => {
                step++;
                const t = step / fadeSteps;
                if (!current.isPlaying || !other.isPlaying) {
                    clearInterval(fadeTimer);
                    fadeTimer = null;
                    return;
                }
                current.volume = this._ambientTargetVolume * (1 - t);
                other.volume = this._ambientTargetVolume * t;
                if (t >= 1) {
                    clearInterval(fadeTimer);
                    fadeTimer = null;
                    current.volume = 0;
                    other.volume = this._ambientTargetVolume;
                    active = active === "A" ? "B" : "A";

                    // Schedule next crossfade after the other bed plays for (duration - crossfadeTime)
                    // This keeps both beds overlapping continuously, masking any OGG gap.
                    fadeTimer = setTimeout(startCrossfade, (duration - crossfadeTime) * 1000);
                }
            }, 16);
        };

        // Schedule first crossfade after bed A has played for (duration - crossfadeStartOffset)
        fadeTimer = setTimeout(startCrossfade, (duration - crossfadeTime) * 1000);

        this.ambientBed = bedA;
        this.ambientBedB = bedB;
        this._ambientFadeTimer = fadeTimer;
        return bedA;
    }

    _createAmbientBedInstance(name, buffer, volume, initialVolume) {
        const sound = new THREE.PositionalAudio(this.listener);
        installPositionalAudioGuard(sound);
        sound.__smName = name;
        sound.setBuffer(buffer);
        sound.setLoop(true); // built-in loop, we crossfade between beds
        sound.setVolume(volume * initialVolume);
        sound.setRefDistance(100);
        sound.setRolloffFactor(1.0);
        sound.setMaxDistance(500);
        sound.setDistanceModel("exponential");

        if (this.reverbEnabled && this.reverb) {
            const send = this.listener.context.createGain();
            send.gain.value = this.reverbWet;
            sound.gain.connect(send);
            send.connect(this.reverb);
            sound.__reverbSend = send;
        }

        this._trackInstance(sound);
        return sound;
    }

    releaseAmbientBed(sound) {
        if (!sound) return;
        if (sound === this.ambientBed) this.ambientBed = null;
        if (sound === this.ambientBedB) this.ambientBedB = null;
        this.release(sound);
        // Clear fade timer when both beds are released
        if (!this.ambientBed && !this.ambientBedB && this._ambientFadeTimer) {
            clearTimeout(this._ambientFadeTimer);
            this._ambientFadeTimer = null;
        }
    }

    // Resume ambient beds after AudioContext suspension (user gesture / focus regain).
    resumeAmbientBed() {
        if (!this.ambientBed && !this.ambientBedB) return;
        if (!this.ensureRunning()) return;
        try {
            if (this.ambientBed && !this.ambientBed.isPlaying) this.ambientBed.play();
            if (this.ambientBedB && !this.ambientBedB.isPlaying) this.ambientBedB.play();
        } catch {}
    }

    // --- AMBIENT SFX PRELOAD ----------------------------------------------
    // Lazy background download of amb-sfx01-10.ogg, one at a time.
    // Caches each buffer in `this.sounds` for later positional playback.
    async preloadAmbientSFX() {
        if (!this.listener) return;
        const base = "audio/";
        for (let i = 1; i <= 10; i++) {
            const name = `amb-sfx${i.toString().padStart(2, "0")}`;
            if (this.sounds.has(name)) continue; // skip already-cached
            const url = `${base}${name}.ogg`;
            await new Promise((resolve) => {
                this.audioLoader.load(
                    url,
                    (buffer) => {
                        if (buffer) this.sounds.set(name, buffer);
                        resolve();
                    },
                    undefined,
                    () => {
                        debugWarn(`[Sound] Could not preload ${name} from ${url}`);
                        resolve();
                    }
                );
            });
        }
    }

    // Play a positional ambient SFX one-shot near a parent object.
    playAmbientSFX(name, parent, volume = 0.5) {
        return this.playPositional(name, parent, volume, 8, 1.0, 60, false);
    }

    // --- REVERB ZONES ------------------------------------------------------
    // Zone-aware reverb: different IR + wet level per zone.
    // Zones: 'outside' (open kitchen, moderate reverb), 'inside' (cereal box,
    // small boxy space, short reverb), 'edge' (near arena edge, more echo).
    setReverbZone(zone) {
        if (!this.listener || !this.reverb) return;
        const ctx = this.listener.context;
        let duration, decay, wet;
        switch (zone) {
            case "inside":
                // Small boxy space — short, tight reverb
                duration = 0.4;
                decay = 0.5;
                wet = 0.3;
                break;
            case "edge":
                // Near arena edge — more echo, longer tail
                duration = 1.2;
                decay = 0.8;
                wet = 0.8;
                break;
            case "outside":
            default:
                // Open kitchen — moderate reverb
                duration = 0.6;
                decay = 0.6;
                wet = 0.5;
                break;
        }
        this.reverb.buffer = generateImpulseResponse(ctx, duration, decay);
        this.setReverbWet(wet);
        this._reverbZone = zone;
    }

    getReverbZone() {
        return this._reverbZone || "outside";
    }

    // --- OCCLUSION ---------------------------------------------------------
    // Occlusion gain multiplier applied to the ambient bed when the camera
    // → player path is obstructed. Value in [0, 1].
    setOcclusionGain(gain) {
        const v = Math.max(0, Math.min(1, Number(gain) || 1));
        this.occlusionGain = v;
    }

    getOcclusionGain() {
        return this.occlusionGain ?? 1;
    }

    toggleReverb() {
        this.reverbEnabled = !this.reverbEnabled;
        return this.reverbEnabled;
    }

    // Try to resume a suspended AudioContext (autoplay policy). Returns true when
    // the context is running and playback may proceed. Fixes P1-#6: mobile
    // gestures + tab-switch suspends previously left play() calls throwing.
    ensureRunning() {
        try {
            const ctx = this.listener?.context;
            if (!ctx) return false;
            if (ctx.state === "running") return true;
            if (ctx.state === "suspended") {
                try {
                    ctx.resume().catch(() => {});
                } catch {}
                return false; // skip this play; the next user-gesture frame will succeed
            }
            if (ctx.state === "interrupted") {
                try {
                    ctx.resume().catch(() => {});
                } catch {}
                return false;
            }
            return ctx.state === "running";
        } catch {
            return false;
        }
    }

    _trackInstance(sound) {
        // P1-#8: cap live nodes. Looping sounds never fire onEnded, so without a
        // cap the Set (and the AudioGraph) grows forever on remount-heavy flows.
        try {
            if (this.instances.size >= MAX_INSTANCES) {
                const oldest = this.instances.values().next().value;
                if (oldest && oldest !== sound) {
                    try {
                        if (oldest.isPlaying) oldest.stop();
                    } catch {}
                    // P0-#2: never remove() inline — this runs from playPositional(),
                    // which can be called from inside useFrame (mid-traversal).
                    scheduleDetach(oldest);
                    this.instances.delete(oldest);
                }
            }
            this.instances.add(sound);
        } catch {}
        this._debugRegister(sound);
    }

    _untrackInstance(sound, reason = "ended") {
        try {
            this.instances.delete(sound);
        } catch {}
        // NOTE: this only stops TRACKING. The node is not detached yet — the
        // deferred flush in scheduleDetach() reports 'detached' later. Marking
        // `detached` here would make the snapshot lie about scene-graph state.
        this._debugMarkStopped(sound);
        try {
            const meta = this._debugMeta.get(sound);
            if (meta) meta.endReason = reason;
        } catch {}
    }

    // --- AUDIO LIFECYCLE DEBUG -------------------------------------------
    // Every sound we create is registered here so a crash can be inspected
    // AFTER the fact: "which nodes were alive, which were never detached?".
    // A node that stays registered long after it stopped playing is the
    // classic symptom of a broken audio lifecycle (orphaned PositionalAudio
    // still parented to the player group).
    _debugRegister(sound) {
        try {
            if (!sound) return;
            this._debugMeta.set(sound, {
                id: ++this._debugCounter,
                name: sound.__smName || "unknown",
                // NOTE: three r183 has NO `isPositionalAudio` flag. Positional audio is
                // detected by the presence of the `panner` node (PositionalAudio only).
                positional: !!sound.panner,
                createdAt: nowMs(),
                parent: sound.parent ? sound.parent.uuid || "parent" : null,
                parentName: sound.parent ? sound.parent.name || sound.parent.type || "unnamed" : null,
                detached: false,
                stopped: false,
            });
            // RETENTION: keep the debug map bounded. Detached nodes are dropped
            // oldest-first; live nodes are always kept so the leak signature
            // (a node created but never detached) stays visible.
            if (this._debugMeta.size > MAX_DEBUG_NODES) {
                for (const [key, m] of this._debugMeta) {
                    if (this._debugMeta.size <= MAX_DEBUG_NODES) break;
                    if (m.detached) this._debugMeta.delete(key);
                }
            }
        } catch {}
    }

    _debugUnregister(sound, reason = "ended") {
        try {
            const meta = this._debugMeta.get(sound);
            if (meta) {
                meta.detached = true;
                meta.stopped = true;
                meta.endReason = reason;
                meta.detachedAt = nowMs();
            }
        } catch {}
    }

    _debugMarkStopped(sound) {
        try {
            const meta = this._debugMeta.get(sound);
            if (meta) meta.stopped = true;
        } catch {}
    }

    /**
     * Snapshot of the audio lifecycle. Safe to call from an error handler.
     * Returns the live instance count plus per-node bookkeeping so we can see
     * nodes that were created but never detached (the leak signature).
     */
    getDebugSnapshot() {
        const nodes = [];
        try {
            for (const [sound, meta] of this._debugMeta) {
                nodes.push({
                    ...meta,
                    isPlaying: !!sound.isPlaying,
                    hasParent: !!sound.parent,
                    stillInScene: !!sound.parent,
                });
            }
        } catch {}
        return {
            at: new Date().toISOString(),
            liveInstances: this.instances ? this.instances.size : 0,
            trackedNodes: nodes.length,
            // Leak signature: a node that is still parented to the scene but is no
            // longer tracked/playing is an orphaned audio node.
            orphanedNodes: nodes.filter((n) => n.hasParent && !n.isPlaying).length,
            nodes,
        };
    }

    // Load a sound into memory
    async load(name, url) {
        if (this.sounds.has(name)) return;

        return new Promise((resolve) => {
            this.audioLoader.load(
                url,
                (buffer) => {
                    this.sounds.set(name, buffer);
                    debugLog("sound", `[Sound] Loaded: ${name}`);
                    resolve(buffer);
                },
                undefined,
                () => {
                    // Silently handle encoding/loading errors to avoid console spam
                    debugWarn(`[Sound] Could not load ${name} from ${url}. (File might be missing or invalid)`);
                    resolve(null);
                }
            );
        });
    }

    // Play a simple global sound (UI, Menu etc)
    playGlobal(name, volume = 0.5, loop = false) {
        try {
            if (!this.listener || !this.sounds.has(name)) return null;
            const buffer = this.sounds.get(name);
            if (!buffer) return null;
            if (!this.ensureRunning()) return null;
            const safeVolume =
                clampVolume(volume, 0.5) * clampVolume(this.masterVolume, 1.0) * clampVolume(this.sfxVolume, 1.0);
            if (!Number.isFinite(safeVolume)) return null;
            const sound = new THREE.Audio(this.listener);
            sound.__smName = name;
            sound.__reverbSend = null; // initialized to null; set per-sound below if reverb is on
            sound.setBuffer(buffer);
            try {
                sound.setVolume(safeVolume);
            } catch {
                return null;
            }
            sound.setLoop(!!loop);
            applyRandomVariation(sound, buffer, !!loop);

            // --- Reverb send (wet path) ---
            // Connect the gain node (not the source, which doesn't exist until play()).
            // Dry path: gain → listener (already wired in THREE.Audio constructor).
            // Wet path: gain → send → reverb → destination.
            if (this.reverbEnabled && this.reverb) {
                const send = this.listener.context.createGain();
                send.gain.value = this.reverbWet;
                sound.gain.connect(send);
                send.connect(this.reverb);
                sound.__reverbSend = send;
            }

            sound.onEnded = () => {
                runBaseOnEnded(sound);
                // Disconnect reverb send so the convolver doesn't hold the node alive
                try {
                    sound.__reverbSend?.disconnect();
                } catch {}
                sound.__reverbSend = null;
                this._untrackInstance(sound);
                scheduleDetach(sound);
            };
            this._trackInstance(sound);
            try {
                sound.play();
            } catch {
                this._untrackInstance(sound);
                scheduleDetach(sound);
                return null;
            }
            return sound;
        } catch {
            return null;
        }
    }

    // Play a 3D sound attached to a specific object.
    // ROOT CAUSE of "Cannot read properties of undefined (reading
    // 'updateMatrixWorld')" on step: the old code called parent.remove(sound)
    // from INSIDE sound.updateMatrixWorld (reached via the NaN-guard detach) and
    // from PlayerController stop paths that run mid-frame. three iterates the
    // live children array with a cached length, so a mid-traversal splice makes
    // children[i] undefined and every later sibling crashes. Fix: (a) NEVER
    // remove() during traversal — scheduleDetach() flushes in a microtask; (b)
    // skip the panner write when the world position is non-finite instead of
    // detaching at all; (c) zero per-frame allocation via shared scratch.
    playPositional(name, parent, volume = 1.0, refDistance = 5, rolloffFactor = 1.0, maxDistance = 50, loop = false) {
        try {
            if (!this.listener || !this.sounds.has(name)) return null;
            const buffer = this.sounds.get(name);
            if (!buffer) return null;
            if (!this.ensureRunning()) return null;
            if (!parent || typeof parent.add !== "function") return null;
            if (!matrixWorldPositionFinite(parent)) return null;
            const safeVolume =
                clampVolume(volume, 1.0) * clampVolume(this.masterVolume, 1.0) * clampVolume(this.sfxVolume, 1.0);
            const sound = new THREE.PositionalAudio(this.listener);
            installPositionalAudioGuard(sound);
            sound.__smName = name;
            sound.__reverbSend = null; // initialized to null; set per-sound below if reverb is on

            sound.setBuffer(buffer);
            try {
                sound.setVolume(safeVolume);
                sound.setRefDistance(finiteOr(refDistance, 5) > 0 ? finiteOr(refDistance, 5) : 5);
                sound.setRolloffFactor(finiteOr(rolloffFactor, 1.0));
                sound.setMaxDistance(finiteOr(maxDistance, 50) > 0 ? finiteOr(maxDistance, 50) : 50);
            } catch {
                return null;
            }
            sound.setDistanceModel("exponential");
            sound.setLoop(!!loop);
            applyRandomVariation(sound, buffer, !!loop);
            parent.add(sound);

            // --- Reverb send (wet path) ---
            // Connect the gain node (not the source, which doesn't exist until play()).
            // Dry path: gain → listener (already wired in THREE.PositionalAudio constructor).
            // Wet path: gain → send → reverb → destination.
            if (this.reverbEnabled && this.reverb) {
                const send = this.listener.context.createGain();
                send.gain.value = this.reverbWet;
                sound.gain.connect(send);
                send.connect(this.reverb);
                sound.__reverbSend = send;
            }

            // AUDIO LIFECYCLE FIX: three binds `source.onended = this.onEnded.bind(this)`
            // INSIDE play(), so `onEnded` MUST be assigned BEFORE play() or the
            // cleanup callback is never invoked and the node leaks.
            sound.onEnded = () => {
                // Chain to three's base onEnded FIRST so `isPlaying`/`_progress` reset.
                runBaseOnEnded(sound);
                // Disconnect reverb send so the convolver doesn't hold the node alive
                try {
                    sound.__reverbSend?.disconnect();
                } catch {}
                sound.__reverbSend = null;
                this._untrackInstance(sound);
                scheduleDetach(sound);
            };
            this._trackInstance(sound);
            try {
                sound.play();
            } catch {
                this._untrackInstance(sound);
                scheduleDetach(sound);
                return null;
            }
            return sound;
        } catch {
            return null;
        }
    }

    setMasterVolume(value) {
        const v = Number(value);
        if (!Number.isFinite(v)) return;
        this.masterVolume = Math.max(0, Math.min(1, v));
        // Master slider is global: push to music, ambient and reverb so one
        // slider silences the whole mix instead of only SFX.
        if (typeof this.setMusicVolume === "function") {
            this.setMusicVolume(this._musicSliderVolume);
        }
        if (typeof this.setAmbientVolume === "function") {
            this.setAmbientVolume(this._ambientSliderVolume);
        }
        if (typeof this.setReverbWet === "function") {
            this.setReverbWet(this.reverbWet);
        }
    }

    // SFX volume (positional one-shots: hits, jumps, powerup pickup, etc.).
    // Separate from the ambient bed so the powerup pickup sound can be
    // silenced without muting the background ambience.
    setSfxVolume(value) {
        const v = Number(value);
        if (!Number.isFinite(v)) return;
        this.sfxVolume = Math.max(0, Math.min(1, v));
    }

    // Ambient bed volume (background ambience). Composes the masterVolume
    // multiplier so the master slider silences ambience too.
    setAmbientVolume(volume) {
        const v = clampVolume(volume, 0.5) * clampVolume(this.masterVolume, 1.0);
        if (!Number.isFinite(v)) return;
        this._ambientTargetVolume = v;
        // Apply immediately to both beds so the change is audible without
        // waiting for the next crossfade loop.
        if (this.ambientBed && typeof this.ambientBed.setVolume === "function") {
            try {
                this.ambientBed.setVolume(v);
            } catch {}
        }
        if (this.ambientBedB && typeof this.ambientBedB.setVolume === "function") {
            try {
                this.ambientBedB.setVolume(v);
            } catch {}
        }
    }

    // Set the playback rate (speed/pitch) on an existing sound instance.
    // Used to tie movement loop speed to velocity — e.g. a speed power-up
    // makes footsteps play faster. Rate is clamped to [0.5, 2.0] to avoid
    // extreme pitch shifts that sound unnatural or break the audio graph.
    setPlaybackRate(sound, rate) {
        if (!sound) return;
        try {
            const r = Math.max(0.5, Math.min(2.0, Number(rate) || 1.0));
            if (!Number.isFinite(r)) return;
            sound.setPlaybackRate(r);
            sound.__smPlaybackRate = r;
        } catch {
            /* never let playback-rate changes break audio */
        }
    }

    // Release a sound that the caller owns (e.g. a movement loop the player
    // controller stops itself). Stops playback, untracks it from `instances`
    // and defers the scene-graph detach so we never splice a parent's children
    // array mid-traversal. Without this, a stopped loop stayed in `instances`
    // forever — the set grew with every walk/run cycle and the MAX_INSTANCES
    // cap started force-killing unrelated live sounds.
    release(sound) {
        if (!sound) return;
        try {
            if (sound.isPlaying) sound.stop();
        } catch {}
        try {
            sound.__reverbSend?.disconnect();
        } catch {}
        sound.__reverbSend = null;
        this._untrackInstance(sound, "released");
        scheduleDetach(sound);
    }

    stopAll() {
        // P0-#2: stop immediately (audio must silence now) but DEFER the scene-graph
        // detach so we never splice a parent's children array mid-traversal.
        try {
            this.instances.forEach((s) => {
                try {
                    if (s.isPlaying) s.stop();
                } catch {}
                try {
                    s.__reverbSend?.disconnect();
                } catch {}
                s.__reverbSend = null;
                scheduleDetach(s);
            });
        } catch {}
        this.instances.clear();
        // Clear ambient fade timer
        if (this._ambientFadeTimer) {
            clearTimeout(this._ambientFadeTimer);
            this._ambientFadeTimer = null;
        }
    }
}

// Synthetic impulse response — exponentially decaying stereo noise.
// No external .wav file required; works offline.
function generateImpulseResponse(context, duration = 0.5, decay = 1.0) {
    const sampleRate = context.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const impulse = context.createBuffer(2, length, sampleRate);
    for (let channel = 0; channel < 2; channel++) {
        const data = impulse.getChannelData(channel);
        for (let i = 0; i < length; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
        }
    }
    return impulse;
}

// --- HIT SOUND VOLUME SCALING -------------------------------------------
// Maps a closing speed (m/s) to a 0-1 volume for hit sounds.
//   - 0 m/s        -> 0 (silent)
//   - referenceSpeed (default 15 m/s) -> 1 (full volume)
//   - intermediate -> linear interpolation
//   - negative     -> 0
//   - above ref    -> clamped to 1
// Never returns NaN or Infinity.
export function computeHitVolume(closingSpeed, referenceSpeed = 15) {
    const speed = Number(closingSpeed);
    const ref = Number(referenceSpeed);
    if (!Number.isFinite(speed) || !Number.isFinite(ref) || ref <= 0) return 0;
    if (speed <= 0) return 0;
    if (speed >= ref) return 1;
    return speed / ref;
}

// Exported for unit tests (each test needs its own instance so the shared
// singleton's state cannot leak between cases).
export {SoundManager};

export const soundManager = new SoundManager();

// --- AUDIO LIFECYCLE DEBUG EXPOSURE ------------------------------------
// Console handles for the bisect. Available in the browser console without
// any rebuild:
//   soundManager.getDebugSnapshot()   -> lifecycle snapshot (live nodes)
//   soundManager.dumpLifecycle()      -> same, but pretty-printed
//   audioDebug.list()                 -> which code paths are enabled
if (typeof window !== "undefined") {
    window.soundManager = soundManager;
    window.dumpAudioLifecycle = () => {
        const snap = soundManager.getDebugSnapshot();
        console.group("[audioDebug] lifecycle snapshot");
        console.log("live instances:", snap.liveInstances, "| tracked nodes:", snap.trackedNodes);
        console.table(snap.nodes);
        console.groupEnd();
        return snap;
    };
}
