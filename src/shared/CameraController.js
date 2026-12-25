/**
 * CameraController — Pure camera math for 3rd person follow camera
 * No React, no Three.js, no Rapier — only plain JS objects and math.
 * Used by PlayerController for local player camera.
 */

const DEFAULT_ZOOM = 12;
const TARGET_Y_OFFSET = 1;
const LOOK_DISTANCE = 100;
const SHOULDER_OFFSET_DEG = -10;
const TOUCH_AUTO_RETURN_MS = 3000;
const CAMERA_SMOOTH_ROT = 20;
const CAMERA_SMOOTH_ZOOM = 15;
const CAMERA_COLLISION_RECOVER = 12;
const CAMERA_COLLISION_EASE_IN = 10;
const MIN_CAMERA_DIST = 0.1;
const MAX_FRAME_DELTA = 0.1;
const PLAYER_VISIBLE_THRESHOLD = 1.2;

/**
 * Create initial camera state
 * @returns {Object} Camera state object (mutated in place by stepCamera)
 */
export function createInitialCameraState() {
    return {
        smoothRotY: Math.PI,
        smoothRotX: 0,
        smoothZoom: DEFAULT_ZOOM,
        currentZoom: DEFAULT_ZOOM,
        intendedZoom: DEFAULT_ZOOM,
        lastPinchTime: 0,
        isTouchDevice: false,
        smoothedTarget: {x: 0, y: 0, z: 0},
        cameraShape: null,
        sweepRadius: 0.5,
        lastGoodCameraPos: null,
        lastGoodLookTarget: null,
    };
}

/**
 * Update camera input from mouse/touch/gamepad
 * @param {Object} cameraState - Camera state from createInitialCameraState
 * @param {Object} input - Input changes
 * @param {number} [input.rotationY] - Camera yaw delta
 * @param {number} [input.rotationX] - Camera pitch delta
 * @param {number} [input.zoomDelta] - Zoom delta (wheel)
 * @param {number} [input.pinchDelta] - Pinch delta (touch)
 * @param {boolean} [input.isTouchDevice] - Touch device flag
 */
export function updateCameraInput(cameraState, input) {
    const dYaw = Number.isFinite(input.rotationY) ? input.rotationY : 0;
    const dPitch = Number.isFinite(input.rotationX) ? input.rotationX : 0;
    const dZoom = Number.isFinite(input.zoomDelta) ? input.zoomDelta : 0;
    const dPinch = Number.isFinite(input.pinchDelta) ? input.pinchDelta : 0;

    // Recover state that a previous non-finite delta may have poisoned.
    if (!Number.isFinite(cameraState.smoothRotY)) cameraState.smoothRotY = 0;
    if (!Number.isFinite(cameraState.smoothRotX)) cameraState.smoothRotX = 0;
    if (!Number.isFinite(cameraState.intendedZoom)) cameraState.intendedZoom = DEFAULT_ZOOM;

    cameraState.smoothRotY += dYaw;
    cameraState.smoothRotX = Math.max(-Math.PI / 3, Math.min(Math.PI / 4, cameraState.smoothRotX + dPitch));

    if (Number.isFinite(input.zoomDelta)) {
        cameraState.intendedZoom = Math.max(2, Math.min(25, cameraState.intendedZoom + dZoom));
        cameraState.lastPinchTime = Date.now();
    }
    if (Number.isFinite(input.pinchDelta)) {
        cameraState.intendedZoom = Math.max(2, Math.min(25, cameraState.intendedZoom + dPinch));
        cameraState.lastPinchTime = Date.now();
    }
    if (input.isTouchDevice !== undefined) {
        cameraState.isTouchDevice = input.isTouchDevice;
    }
}

/**
 * Step camera simulation for one frame
 * @param {Object} params
 * @param {Object} params.playerPos - {x, y, z} world position of player
 * @param {number} params.rotationY - Camera yaw (radians)
 * @param {number} params.rotationX - Camera pitch (radians)
 * @param {number} params.delta - Frame delta time
 * @param {Object} params.cameraState - Camera state from createInitialCameraState (mutated)
 * @param {Function} params.castShape - Rapier castShape function (world, shape, rigidBodyRef)
 * @param {number} [params.DEFAULT_ZOOM=12] - Default zoom distance
 * @returns {Object} { cameraPos, lookTarget, zoom, cameraState, playerVisible }
 */
export function stepCamera(params) {
    const {
        playerPos,
        rotationY,
        rotationX,
        delta,
        cameraState,
        castShape,
        DEFAULT_ZOOM: defaultZoom = DEFAULT_ZOOM,
    } = params;

    // A NaN/Infinity/zero/huge delta poisons damp() and the smoothed camera state
    // permanently. Clamp to a sane range and fall back to a fixed step.
    let frameDelta = Number(delta);
    if (!Number.isFinite(frameDelta) || frameDelta <= 0) frameDelta = 1 / 60;
    frameDelta = Math.min(frameDelta, MAX_FRAME_DELTA);

    // 1. Smooth the raw inputs
    const rawRotY = Number.isFinite(rotationY) ? rotationY : 0;
    const rawRotX = Number.isFinite(rotationX) ? rotationX : 0;
    const rawZoom = Number.isFinite(cameraState.intendedZoom) ? cameraState.intendedZoom : defaultZoom;

    // Recover state a previous non-finite frame may have poisoned.
    if (!Number.isFinite(cameraState.smoothRotY)) cameraState.smoothRotY = rawRotY;
    if (!Number.isFinite(cameraState.smoothRotX)) cameraState.smoothRotX = rawRotX;
    if (!Number.isFinite(cameraState.smoothZoom)) cameraState.smoothZoom = rawZoom;
    if (!Number.isFinite(cameraState.currentZoom)) cameraState.currentZoom = defaultZoom;
    if (!Number.isFinite(cameraState.intendedZoom)) cameraState.intendedZoom = rawZoom;

    cameraState.smoothRotY = damp(cameraState.smoothRotY, rawRotY, CAMERA_SMOOTH_ROT, frameDelta);
    cameraState.smoothRotX = damp(cameraState.smoothRotX, rawRotX, CAMERA_SMOOTH_ROT, frameDelta);
    cameraState.smoothZoom = damp(cameraState.smoothZoom, rawZoom, CAMERA_SMOOTH_ZOOM, frameDelta);

    // 2. Touch auto-return: after 3s of no pinch/scroll on touch devices, drift back to default
    if (cameraState.isTouchDevice && Date.now() - cameraState.lastPinchTime > TOUCH_AUTO_RETURN_MS) {
        cameraState.intendedZoom = damp(cameraState.intendedZoom, defaultZoom, 2, frameDelta);
        cameraState.smoothZoom = cameraState.intendedZoom;
    }

    // 3. Determine camera direction vector
    const upAxis = {x: 0, y: 1, z: 0};
    const rightAxis = {x: 1, y: 0, z: 0};

    const cameraOffset = vec3ApplyAxisAngle(
        vec3ApplyAxisAngle({x: 0, y: 0, z: 1}, rightAxis, cameraState.smoothRotX),
        upAxis,
        cameraState.smoothRotY
    );

    const rayDirection = vec3Normalize({...cameraOffset});

    // 4. Define the Ray Origin (Target Point) with smoothing. A non-finite
    // playerPos must not be written into smoothedTarget: vec3Lerp would then
    // poison the target forever and every downstream camera transform would be
    // non-finite (the AudioListener throws on the resulting NaN ramp).
    const px = Number(playerPos?.x);
    const py = Number(playerPos?.y);
    const pz = Number(playerPos?.z);
    const hasFinitePlayerPos = Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz);
    const target = cameraState.smoothedTarget;
    const targetIsFinite =
        Number.isFinite(target.x) && Number.isFinite(target.y) && Number.isFinite(target.z);

    if (targetIsFinite) {
        if (hasFinitePlayerPos) {
            const currentTarget = {x: px, y: py + TARGET_Y_OFFSET, z: pz};
            cameraState.smoothedTarget = vec3Lerp(target, currentTarget, 1 - Math.exp(-15 * frameDelta));
        }
    } else {
        cameraState.smoothedTarget = hasFinitePlayerPos
            ? {x: px, y: py + TARGET_Y_OFFSET, z: pz}
            : {x: 0, y: TARGET_Y_OFFSET, z: 0};
    }

    const rayOrigin = cameraState.smoothedTarget;

    // 5. ShapeCast — sweep from PLAYER CENTER with a fixed ball
    let maxSafeDist = cameraState.smoothZoom;

    try {
        if (!cameraState.cameraShape) {
            cameraState.cameraShape = castShape.createShape(cameraState.sweepRadius);
        }

        const shapeRotation = {w: 1.0, x: 0.0, y: 0.0, z: 0.0};
        const shapeVelocity = {x: rayDirection.x, y: rayDirection.y, z: rayDirection.z};
        const castOrigin = hasFinitePlayerPos ? {x: px, y: py + TARGET_Y_OFFSET, z: pz} : rayOrigin;
        const hit = castShape.cast(
            castOrigin,
            shapeRotation,
            shapeVelocity,
            cameraState.cameraShape,
            cameraState.smoothZoom,
            castShape.excludeRigidBody
        );

        const shapeToi =
            hit && (Number.isFinite(hit.toi)
                ? hit.toi
                : (typeof hit.time_of_impact === "function"
                    ? hit.time_of_impact()
                    : hit.time_of_impact));
        if (Number.isFinite(shapeToi)) {
            maxSafeDist = shapeToi;
        }
    } catch (e) {
        // Fallback: single ray from player center
        const fbHit = castShape.castRay?.(
            {origin: rayOrigin, direction: rayDirection},
            cameraState.smoothZoom,
            castShape.excludeRigidBody
        );
        const rayToi =
            fbHit && (Number.isFinite(fbHit.toi)
                ? fbHit.toi
                : (typeof fbHit.timeOfImpact === "function"
                    ? fbHit.timeOfImpact()
                    : (typeof fbHit.time_of_impact === "function"
                        ? fbHit.time_of_impact()
                        : (fbHit.timeOfImpact ?? fbHit.time_of_impact))));
        if (Number.isFinite(rayToi)) {
            maxSafeDist = Math.max(MIN_CAMERA_DIST, rayToi - 0.5);
        }
    }

    // Hard clamp to ensure the camera doesn't flip through the target
    maxSafeDist = Math.max(MIN_CAMERA_DIST, maxSafeDist);
    if (!Number.isFinite(maxSafeDist)) maxSafeDist = cameraState.smoothZoom;

    // 6. Rubber-band interpolation of the ACTUAL zoom distance
    if (!Number.isFinite(cameraState.currentZoom)) {
        cameraState.currentZoom = defaultZoom;
    }

    if (cameraState.currentZoom > maxSafeDist) {
        // Collision detected — ease inward gradually
        cameraState.currentZoom = damp(cameraState.currentZoom, maxSafeDist, CAMERA_COLLISION_EASE_IN, frameDelta);
    } else {
        // Path is clear — recover toward intended zoom
        cameraState.currentZoom = damp(
            cameraState.currentZoom,
            cameraState.intendedZoom,
            CAMERA_COLLISION_RECOVER,
            frameDelta
        );
        // Also clamp to maxSafeDist so we never go through geometry
        cameraState.currentZoom = Math.min(cameraState.currentZoom, maxSafeDist);
    }

    // Prevent NaN corruption
    if (!Number.isFinite(cameraState.currentZoom)) {
        cameraState.currentZoom = defaultZoom;
    }

    // 7. Calculate absolute camera coordinates
    const cameraPos = vec3Add(rayOrigin, vec3Scale(rayDirection, cameraState.currentZoom));

    // 8. Look past the shoulder into the distance
    const lookDir = vec3ApplyAxisAngle(rayDirection, upAxis, SHOULDER_OFFSET_DEG * (Math.PI / 180));
    const lookTarget = vec3Add(rayOrigin, vec3Scale(lookDir, -LOOK_DISTANCE));

    const cameraPosFinite =
        Number.isFinite(cameraPos.x) && Number.isFinite(cameraPos.y) && Number.isFinite(cameraPos.z);
    const lookTargetFinite =
        Number.isFinite(lookTarget.x) && Number.isFinite(lookTarget.y) && Number.isFinite(lookTarget.z);

    if (cameraPosFinite && lookTargetFinite) {
        cameraState.lastGoodCameraPos = cameraPos;
        cameraState.lastGoodLookTarget = lookTarget;
    } else {
        // Unreachable after sanitization, but never hand a non-finite transform
        // to the renderer: reuse the last good camera pose instead.
        const fallbackPos = cameraState.lastGoodCameraPos || {x: 0, y: 100, z: 12};
        const fallbackLook = cameraState.lastGoodLookTarget || {x: 0, y: 101, z: 0};
        return {
            cameraPos: {...fallbackPos},
            lookTarget: {...fallbackLook},
            zoom: cameraState.currentZoom,
            cameraState,
            playerVisible: cameraState.currentZoom > PLAYER_VISIBLE_THRESHOLD,
        };
    }

    // 9. Player visibility (hide if camera squished)
    const playerVisible = cameraState.currentZoom > PLAYER_VISIBLE_THRESHOLD;

    return {
        cameraPos,
        lookTarget,
        zoom: cameraState.currentZoom,
        cameraState,
        playerVisible,
    };
}

// --- Math Helpers (pure, no dependencies) ---

function damp(current, target, lambda, dt) {
    return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function vec3Add(a, b) {
    return {x: a.x + b.x, y: a.y + b.y, z: a.z + b.z};
}

function vec3Scale(v, s) {
    return {x: v.x * s, y: v.y * s, z: v.z * s};
}

function vec3Normalize(v) {
    const len = Math.hypot(v.x, v.y, v.z);
    if (len < 1e-6) return {x: 0, y: 0, z: 0};
    return {x: v.x / len, y: v.y / len, z: v.z / len};
}

function vec3Lerp(a, b, t) {
    return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
    };
}

function vec3ApplyAxisAngle(v, axis, angle) {
    // Rodrigues' rotation formula
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const dot = v.x * axis.x + v.y * axis.y + v.z * axis.z;
    const crossX = axis.y * v.z - axis.z * v.y;
    const crossY = axis.z * v.x - axis.x * v.z;
    const crossZ = axis.x * v.y - axis.y * v.x;
    return {
        x: v.x * cos + crossX * sin + axis.x * dot * (1 - cos),
        y: v.y * cos + crossY * sin + axis.y * dot * (1 - cos),
        z: v.z * cos + crossZ * sin + axis.z * dot * (1 - cos),
    };
}
