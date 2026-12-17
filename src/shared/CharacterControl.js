import {PLAYER_BASELINE} from "../config/playerConfig.js";
import {MOVEMENT_CONVENTION} from "./movementConventions.js";

export {PLAYER_BASELINE};

export function getWalkSpeed() {
    return PLAYER_BASELINE.movement.walkSpeed;
}

export function getSprintSpeed() {
    return PLAYER_BASELINE.movement.sprintSpeed;
}

export function getDashSpeed() {
    return PLAYER_BASELINE.dash.dashSpeed;
}

export function getSlideSpeed() {
    return PLAYER_BASELINE.movement.slideSpeed;
}

export function getSpeed(walk) {
    return walk ? getWalkSpeed() : getSprintSpeed();
}

export function getJumpVelocity() {
    return PLAYER_BASELINE.movement.jumpVelocity;
}

export function getAirJumpVelocity() {
    return PLAYER_BASELINE.movement.airJumpVelocity;
}

export function computeVelocity(input, camRot, speed) {
    const {w, a, s, d, mobileInputX = 0, mobileInputY = 0, gpAxesLx = 0, gpAxesLy = 0} = input || {};

    const finite = (v) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
    };
    const moveX = finite(d) - finite(a) + finite(mobileInputX) + finite(gpAxesLx);
    const moveZ = finite(s) - finite(w) - finite(mobileInputY) + finite(gpAxesLy);

    // Guard against invalid camRot/speed that would produce NaN in physics
    const safeCamRot = Number.isFinite(camRot) ? camRot : 0;
    const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 0;

    if (moveX === 0 && moveZ === 0 || safeSpeed === 0) {
        return {vx: 0, vz: 0};
    }

    const length = Math.hypot(moveX, moveZ);
    const nx = moveX / length;
    const nz = moveZ / length;

    // Use movementConventions adapter for rotation → direction mapping
    // Note: nz is negative for forward (w=true gives moveZ=-1), so we use -nz for forward amount
    const forward = MOVEMENT_CONVENTION.camRotToWorldForward(safeCamRot);
    const right = MOVEMENT_CONVENTION.camRotToWorldRight(safeCamRot);
    const vx = (nx * right.x - nz * forward.x) * safeSpeed;
    const vz = (nx * right.z - nz * forward.z) * safeSpeed;

    return {vx, vz};
}

export function isGrounded(pos, obstacles = []) {
    if (!pos || pos.y <= 5.5) return true;
    if (pos.y >= 99 && pos.y <= 105.5) return true;

    for (const obs of obstacles) {
        const halfW = (obs.w || 30) / 2;
        const halfH = (obs.h || 36) / 2;
        const halfD = (obs.d || 12) / 2;
        const topY = obs.y + halfH;
        if (
            pos.x >= obs.x - halfW - 1.5 &&
            pos.x <= obs.x + halfW + 1.5 &&
            pos.z >= obs.z - halfD - 1.5 &&
            pos.z <= obs.z + halfD + 1.5 &&
            pos.y <= topY + 1.5 &&
            pos.y >= topY - 0.5
        ) {
            return true;
        }
    }
    return false;
}

export function getGroundY(pos, obstacles = []) {
    if (!pos) return -1;
    if (pos.y <= 5.5) return 0;
    if (pos.y >= 99 && pos.y <= 105.5) return 101;

    for (const obs of obstacles) {
        const halfW = (obs.w || 30) / 2;
        const halfH = (obs.h || 36) / 2;
        const halfD = (obs.d || 12) / 2;
        const topY = obs.y + halfH;
        if (
            pos.x >= obs.x - halfW - 1.5 &&
            pos.x <= obs.x + halfW + 1.5 &&
            pos.z >= obs.z - halfD - 1.5 &&
            pos.z <= obs.z + halfD + 1.5 &&
            pos.y <= topY + 1.5 &&
            pos.y >= topY - 0.5
        ) {
            return topY;
        }
    }
    return -1;
}

export function getGroundedState(pos, obstacles = []) {
    return {grounded: isGrounded(pos, obstacles)};
}

export function applyJump(currentVy, grounded, jumpCount, maxJumps, delta = 1 / 30) {
    const jumpVelocity = getJumpVelocity();
    const airJumpVelocity = getAirJumpVelocity();
    const launchFrames = 6;
    const landFrames = 10;
    const doublejumpFrames = 15;
    const liftoffDelay = Math.max(0.05, (launchFrames - 6) / 30);

    let phase = 'none';
    let timer = 0;
    let physicsJumped = true;
    let jumpVel = null;

    if (grounded) {
        jumpCount = 0;

        if ((phase === 'air' || phase === 'doublejump') && currentVy <= 0.1) {
            phase = 'land';
            timer = landFrames / (30 * 1.6);
        }

        if (phase === 'land' || phase === 'none') {
            if (currentVy !== undefined && Math.abs(currentVy) < 2.0) {
                phase = 'launch';
                timer = launchFrames / 30;
                physicsJumped = false;
            } else if (phase === 'land') {
                timer -= delta;
                if (timer <= 0) phase = 'none';
            }
        }

        if (phase === 'launch') {
            timer -= delta;
            if (!physicsJumped && timer <= liftoffDelay) {
                jumpVel = jumpVelocity;
                physicsJumped = true;
            }
            if (timer <= 0) phase = 'air';
        }
    } else {
        if (phase === 'none' || phase === 'land') phase = 'air';

        if (
            (phase === 'air' || phase === 'launch' || phase === 'doublejump') &&
            currentVy !== undefined &&
            jumpCount < maxJumps - 1
        ) {
            jumpVel = airJumpVelocity;
            jumpCount += 1;
            phase = 'doublejump';
            timer = Math.max(doublejumpFrames / 30, 15 / 30);
        }

        if (phase === 'doublejump') {
            timer -= delta;
            if (timer <= 0) phase = 'air';
        }

        if (phase === 'launch') {
            timer -= delta;
            if (!physicsJumped && timer <= liftoffDelay) {
                jumpVel = jumpVelocity;
                physicsJumped = true;
            }
            if (timer <= 0) phase = 'air';
        }
    }

    return {phase, timer, jumpCount, physicsJumped, jumpVel};
}

export function applyDash(currentVx, currentVz, camRot, dashSpeed) {
    const dashDirX = -Math.sin(camRot);
    const dashDirZ = -Math.cos(camRot);
    const dashVx = dashDirX * dashSpeed;
    const dashVz = dashDirZ * dashSpeed;
    const vx = currentVx + dashVx * 0.5;
    const vz = currentVz + dashVz * 0.5;
    return {vx, vz};
}

export function applySlide(currentVx, currentVz, camRot, slideSpeed) {
    const slideDirX = -Math.sin(camRot);
    const slideDirZ = -Math.cos(camRot);
    const slideVx = slideDirX * slideSpeed;
    const slideVz = slideDirZ * slideSpeed;
    const vx = currentVx + slideVx * 0.3;
    const vz = currentVz + slideVz * 0.3;
    return {vx, vz};
}

export function applyKnockback(dir, force, impact) {
    const normalizedForce = Math.min(1, force / 250);
    const vx = dir.x * force;
    const vz = dir.z * force;
    const duration = 0.55;
    return {vx, vz, duration};
}

export function resolveImpact(a, b, opts = {}) {
    const A = {x: a?.x, z: a?.z, vx: a?.vx, vz: a?.vz};
    const B = {x: b?.x, z: b?.z, vx: b?.vx, vz: b?.vz};

    const hasValidValues = (obj) => obj && Number.isFinite(obj.x) && Number.isFinite(obj.z) && Number.isFinite(obj.vx) && Number.isFinite(obj.vz);
    if (!hasValidValues(A) || !hasValidValues(B)) {
        return {contact: {x: 1, z: 0}, closingSpeed: 0, aggressor: null, victim: null, knockDir: {x: 0, z: 0}, impact: 0};
    }

    const minClosing = opts.minClosingSpeed ?? 2;
    const refSpeed = opts.referenceSpeed ?? 40;

    const ax = A?.x ?? 0, az = A?.z ?? 0, avx = A?.vx ?? 0, avz = A?.vz ?? 0;
    const bx = B?.x ?? 0, bz = B?.z ?? 0, bvx = B?.vx ?? 0, bvz = B?.vz ?? 0;

    const dx = bx - ax, dz = bz - az;
    const dist = Math.hypot(dx, dz);

    const empty = {contact: {x: 1, z: 0}, closingSpeed: 0, aggressor: null, victim: null, knockDir: {x: 0, z: 0}, impact: 0};
    if (!(dist > 1e-4)) return empty;

    const nx = dx / dist, nz = dz / dist;
    const aAlong = avx * nx + avz * nz;
    const bAlong = bvx * nx + bvz * nz;
    const aDrive = Math.max(0, aAlong);
    const bDrive = Math.max(0, -bAlong);
    const closingSpeed = aDrive + bDrive;

    if (closingSpeed < minClosing) {
        return {...empty, contact: {x: nx, z: nz}, closingSpeed};
    }

    const aggressor = aDrive >= bDrive ? "a" : "b";
    const victim = aggressor === "a" ? "b" : "a";
    const sign = aggressor === "a" ? 1 : -1;
    const impact = Math.min(1, closingSpeed / refSpeed);

    return {
        contact: {x: nx, z: nz},
        closingSpeed,
        aggressor,
        victim,
        knockDir: {x: nx * sign, z: nz * sign},
        impact,
    };
}