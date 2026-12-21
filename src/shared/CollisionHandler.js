/**
 * CollisionHandler — Pure impact resolution for all entity types
 * Uses shared resolveImpact from characterControl.js
 * Shared between client (PlayerController) and server (physics-worker for bots/TinCans)
 */

import {resolveImpact} from "./characterControl.js";

const SLIDE_COOLDOWN_BASE = 0.3; // seconds
const IMPACT_TRACKER_WINDOW = 2000; // ms

/**
 * Handle collision between two entities
 * @param {Object} params
 * @param {Object} params.event - Rapier collision event
 * @param {Object} params.attacker - { id, body, sliding, velocity, powerUp, playerGroupRef, soundManager, ... }
 * @param {Object} params.victim - { id, body, isBot, velocity, ... }
 * @param {Object} params.world - Rapier world
 * @param {Function} params.soundManager.playPositional - Sound playback
 * @param {Function} params.triggerRipple - Screen ripple effect
 * @param {Function} params.triggerSlideImpact - Slide impact glitch
 * @param {Function} params.addShockwave - World shockwave
 * @param {Function} params.sendUpdate - Network broadcast (mockable)
 * @param {Object} params.PLAYER_BASELINE - Config constants
 * @param {Function} params.getPowerUpEffect - Power-up effect getter
 * @param {Function} params.applyBotKnockback - Bot knockback function (server only)
 * @param {Function} params.damageBot - Bot damage function (server only)
 * @param {Function} params.getBotVelocity - Get bot velocity for aggression detection
 * @param {Object} params.BOT_COMBAT - Bot combat config
 * @param {Object} params.victimBodyRef - Victim's rigid body ref (for victim-side knockback)
 * @param {Object} params.victimPlayerGroupRef - Victim's player group ref (for sounds)
 * @param {Object} params.impactTracker - Set for deduplication
 * @returns {Object} { attackerKnockback, victimKnockback, effects }
 */
export function handleCollision(params) {
    const {
        event,
        attacker,
        victim,
        world,
        soundManager,
        triggerRipple,
        triggerSlideImpact,
        addShockwave,
        sendUpdate,
        PLAYER_BASELINE,
        getPowerUpEffect,
        applyBotKnockback,
        damageBot,
        getBotVelocity,
        BOT_COMBAT,
        victimBodyRef,
        victimPlayerGroupRef,
        impactTracker,
    } = params;

    // Only process contact start events
    if (event.type !== "start") return {attackerKnockback: false, victimKnockback: false, effects: []};

    // Avoid duplicate ripple triggers for the same object within a short window
    // TinCan collisions are excluded — TinCanPhysics has its own cooldown
    const isTinCan = victim.isTinCan === true;
    if (!isTinCan && impactTracker) {
        const uniqueId = victim.id ?? `contact_${event.contactPoint?.x}`;
        if (impactTracker.has(uniqueId)) return {attackerKnockback: false, victimKnockback: false, effects: []};
        impactTracker.add(uniqueId);
        setTimeout(() => impactTracker.delete(uniqueId), IMPACT_TRACKER_WINDOW);
    }

    // Check if this is a slide impact (one entity sliding, other not)
    const attackerSliding = attacker.sliding === true;
    const victimSliding = victim.sliding === true;

    // Only process if exactly one is sliding (slide impact)
    if (attackerSliding === victimSliding) {
        return {attackerKnockback: false, victimKnockback: false, effects: []};
    }

    const slidingEntity = attackerSliding ? attacker : victim;
    const staticEntity = attackerSliding ? victim : attacker;
    const isAttackerSliding = attackerSliding;

    // Get contact normal and impulse
    const contactNormal = event.normal(); // {x, y, z}
    const impulse = event.impulse() || 1.0;

    // Only apply knockback if horizontal impact is significant
    const horizontalImpulse = Math.hypot(contactNormal.x, contactNormal.z);
    if (horizontalImpulse < 0.1) {
        return {attackerKnockback: false, victimKnockback: false, effects: []};
    }

    // Calculate knockback direction (horizontal only)
    const knockDir = {x: contactNormal.x, z: contactNormal.z};
    const knockLen = Math.hypot(knockDir.x, knockDir.z);
    if (knockLen < 1e-4) return {attackerKnockback: false, victimKnockback: false, effects: []};
    knockDir.x /= knockLen;
    knockDir.z /= knockLen;

    // Get power-up multipliers
    const slidePowerUp = slidingEntity.powerUp;
    const hasSlidePowerUp = slidePowerUp?.category === "slide";
    const hasSpeedPowerUp = slidePowerUp?.category === "speed";

    const blastPowerMultiplier = hasSlidePowerUp
        ? getPowerUpEffect("slide", slidePowerUp.rarity, "blastPowerMultiplier")
        : 1;
    const knockbackReduction = hasSpeedPowerUp
        ? getPowerUpEffect("speed", slidePowerUp.rarity, "knockbackReduction")
        : 1;

    const slideMultiplier = blastPowerMultiplier * knockbackReduction;
    const BLAST_POWER = PLAYER_BASELINE.knockback.baseBlastPower * slideMultiplier;
    const UPWARD_POP = hasSpeedPowerUp
        ? PLAYER_BASELINE.knockback.speedUpwardPop
        : PLAYER_BASELINE.knockback.baseUpwardPop;

    // Contact point for effects
    const contactPoint = event.contactPoint();
    const shockwavePos = contactPoint
        ? [contactPoint.x, contactPoint.y, contactPoint.z]
        : [slidingEntity.body.translation().x, slidingEntity.body.translation().y, slidingEntity.body.translation().z];

    const effects = [];

    // Apply knockback to victim
    let victimKnockback = false;
    if (staticEntity.body && staticEntity.body.setLinvel) {
        const currentVel = staticEntity.body.linvel();
        const knockVx = knockDir.x * BLAST_POWER;
        const knockVz = knockDir.z * BLAST_POWER;

        staticEntity.body.setLinvel(
            {
                x: knockVx,
                y: currentVel.y + UPWARD_POP,
                z: knockVz,
            },
            true
        );
        victimKnockback = true;

        // Track knockback on victim so input processing doesn't overwrite it
        if (staticEntity.isBot && applyBotKnockback) {
            applyBotKnockback(staticEntity.id, knockDir, BLAST_POWER);
            if (damageBot) damageBot(staticEntity.id, 10, "local"); // BOT_COMBAT.hitDamage
        }
    }

    // Visual effects
    if (addShockwave) {
        addShockwave(shockwavePos, 1.0); // intensity
        effects.push("shockwave");
    }

    if (triggerRipple) {
        triggerRipple();
        effects.push("ripple");
    }

    if (triggerSlideImpact) {
        triggerSlideImpact();
        effects.push("slideImpact");
    }

    // Hit sound — volume scales with closing speed
    const attackerSpeed = Math.hypot(slidingEntity.velocity?.x || 0, slidingEntity.velocity?.z || 0);
    const hitVol = computeHitVolume(attackerSpeed);
    if (soundManager && slidingEntity.playerGroupRef) {
        try {
            soundManager.playPositional("hit", slidingEntity.playerGroupRef.current, hitVol, 5, 1.0, 50, false);
        } catch {}
    }

    // TinCan specific sound
    if (isTinCan && soundManager && slidingEntity.playerGroupRef) {
        const playerSpeed = attackerSpeed;
        const hitVol = Math.min(Math.max(playerSpeed / 80, 0.1) * blastPowerMultiplier, 2);
        try {
            soundManager.playPositional("metal-hit", slidingEntity.playerGroupRef.current, hitVol, 10, 1.0, 50, false);
        } catch {}
    }

    // Send network message for server validation
    if (sendUpdate && isAttackerSliding) {
        sendUpdate({
            type: "impact",
            victimId: staticEntity.id,
            dir: [knockDir.x, 0, knockDir.z],
            position: contactPoint ? [contactPoint.x, contactPoint.y, contactPoint.z] : null,
            slideMultiplier,
        });
    }

    // Slide termination on impact for attacker
    if (isAttackerSliding && slidingEntity.slideStateRef) {
        slidingEntity.slideStateRef.isSliding = false;
        slidingEntity.slideStateRef.slideFadeRef = true;
    }

    // --- VICTIM-SIDE KNOCKBACK (when a sliding player hits the victim) ---
    // If the victim is NOT sliding but the attacker IS, apply knockback to the victim
    if (isAttackerSliding && victimBodyRef && victimBodyRef.current) {
        const attackerVel = attacker.velocity || {x: 0, z: 0};
        const attackerSpeed = Math.hypot(attackerVel.x, attackerVel.z);

        // Calculate glancing blow direction
        const attackerPos = {x: attacker.body?.translation?.()?.x ?? 0, z: attacker.body?.translation?.()?.z ?? 0};
        const victimPos = {x: victim.body?.translation?.()?.x ?? 0, z: victim.body?.translation?.()?.z ?? 0};
        const gvx = victimPos.x - attackerPos.x;
        const gvz = victimPos.z - attackerPos.z;
        const gLen = Math.hypot(gvx, gvz);
        const glanceDir = gLen > 1e-4 ? {x: gvx / gLen, z: gvz / gLen} : {x: 0, z: 1};

        // Blend attacker velocity with glancing blow
        const aLen = Math.hypot(attackerVel.x, attackerVel.z);
        const velDir = aLen > 1e-4 ? {x: attackerVel.x / aLen, z: attackerVel.z / aLen} : glanceDir;

        const finalDir = {
            x: velDir.x * 0.7 + glanceDir.x * 0.3,
            z: velDir.z * 0.7 + glanceDir.z * 0.3,
        };
        const finalDirLen = Math.hypot(finalDir.x, finalDir.z);
        if (finalDirLen < 1e-8) {
            finalDir.x = glanceDir.x;
            finalDir.z = glanceDir.z;
        } else {
            finalDir.x /= finalDirLen;
            finalDir.z /= finalDirLen;
        }

        // Scale force by attacker speed
        const rawMult = victim.slideMultiplier || 1;
        const slideMultiplier = Number.isFinite(rawMult) ? rawMult : 1;
        const force = Number.isFinite(attackerSpeed) ? Math.max(attackerSpeed * 800 * slideMultiplier, 25) : 25;
        const safeForce = Math.min(force, 50000);

        // Play hit sound
        if (safeForce > 0 && soundManager && victimPlayerGroupRef) {
            try {
                soundManager.playPositional("hit", victimPlayerGroupRef.current, 1, 5, 1.0, 50, false);
            } catch {}
        }

        // Apply impulse to victim
        try {
            if ([finalDir.x, finalDir.z].every(Number.isFinite)) {
                victimBodyRef.current.applyImpulse(
                    {
                        x: finalDir.x * safeForce,
                        y: safeForce,
                        z: finalDir.z * safeForce,
                    },
                    true
                );
            }
        } catch {}

        // Trigger ripple
        if (triggerRipple) {
            triggerRipple();
        }
    }

    // --- BOT AGGRESSION DETECTION ---
    if (victim.isBot && applyBotKnockback && damageBot && getBotVelocity && BOT_COMBAT) {
        const botVel = getBotVelocity(victim.id) || {x: 0, z: 0};
        const bvx = Number(botVel.x ?? 0);
        const bvz = Number(botVel.z ?? 0);
        const impact = resolveImpact(
            {
                x: attacker.body?.translation?.()?.x ?? 0,
                z: attacker.body?.translation?.()?.z ?? 0,
                vx: attacker.velocity?.x ?? 0,
                vz: attacker.velocity?.z ?? 0,
            },
            {
                x: victim.body?.translation?.()?.x ?? 0,
                z: victim.body?.translation?.()?.z ?? 0,
                vx: Number.isFinite(bvx) ? bvx : 0,
                vz: Number.isFinite(bvz) ? bvz : 0,
            }
        );
        if (impact.aggressor === "a") {
            applyBotKnockback(victim.id, impact.knockDir, BLAST_POWER);
            damageBot(victim.id, BOT_COMBAT.hitDamage, "local");
        }
    }

    return {
        attackerKnockback: false,
        victimKnockback,
        effects,
    };
}

/**
 * Handle victim-side knockback (when a sliding player hits me)
 * @param {Object} params
 * @param {Object} params.event - Rapier collision event
 * @param {Object} params.attacker - Sliding entity { id, body, velocity, slideMultiplier }
 * @param {Object} params.victim - Me { body, rigidBodyRef, playerGroupRef, soundManager, triggerRipple }
 * @param {Object} params.world - Rapier world
 * @returns {Object} { victimKnockback }
 */
export function handleVictimKnockback(params) {
    const {event, attacker, victim, world, soundManager, triggerRipple} = params;

    // Only react to sliding attacks (not when we are the victim of non-slide)
    if (!attacker.sliding) return {victimKnockback: false};

    // Reuse snapshots — do NOT call other.translation()/linvel() again
    const attackerPos = attacker.body.translation();
    const victimPos = victim.body.translation();
    const attackerVel = attacker.body.linvel();

    // Calculate Glancing Blow (Offset Vector) — guard zero-length
    const gvx = victimPos.x - attackerPos.x;
    const gvz = victimPos.z - attackerPos.z;
    const gLen = Math.hypot(gvx, gvz);
    const glanceDir = gLen > 1e-4 ? {x: gvx / gLen, z: gvz / gLen} : {x: 0, z: 1};

    // Blend Attacker Velocity with Glancing Blow
    const aLen = Math.hypot(attackerVel.x, attackerVel.z);
    const velDir = aLen > 1e-4 ? {x: attackerVel.x / aLen, z: attackerVel.z / aLen} : {...glanceDir};

    const finalDir = {
        x: velDir.x * 0.7 + glanceDir.x * 0.3,
        z: velDir.z * 0.7 + glanceDir.z * 0.3,
    };
    const finalLen = Math.hypot(finalDir.x, finalDir.z);
    if (finalLen < 1e-8) {
        finalDir.x = glanceDir.x;
        finalDir.z = glanceDir.z;
    } else {
        finalDir.x /= finalLen;
        finalDir.z /= finalLen;
    }

    // Scale force by player speed
    const rawMult = attacker.slideMultiplier || 1;
    const slideMultiplier = Number.isFinite(rawMult) ? rawMult : 1;
    const attackerSpeed = Math.hypot(attackerVel.x, attackerVel.z);
    const force = Number.isFinite(attackerSpeed) ? Math.max(attackerSpeed * 800 * slideMultiplier, 25) : 25;
    const safeForce = Math.min(force, 50000);

    // Hit sound
    if (soundManager && victim.playerGroupRef) {
        try {
            soundManager.playPositional("hit", victim.playerGroupRef.current, 1, 5, 1.0, 50, false);
        } catch {}
    }

    // Apply impulse to victim
    if (victim.rigidBodyRef?.current) {
        try {
            victim.rigidBodyRef.current.applyImpulse(
                {
                    x: finalDir.x * safeForce,
                    y: safeForce, // slight upward pop
                    z: finalDir.z * safeForce,
                },
                true
            );
        } catch {}
    }

    // Trigger screen-space ripple displacement for the victim
    if (triggerRipple) {
        triggerRipple();
    }

    return {victimKnockback: true};
}

/**
 * Compute hit volume based on closing speed
 */
function computeHitVolume(closingSpeed) {
    // Volume scales with speed, clamped
    return Math.min(Math.max(closingSpeed / 40, 0.3), 1.5);
}

/**
 * Resolve slide impact between two entities (shared logic)
 * @returns {Object} { attackerAction, victimAction, contactPoint, normal, impulse }
 */
export function resolveSlideImpact(attacker, victim, event, world) {
    const contactNormal = event.normal();
    const impulse = event.impulse() || 1.0;
    const contactPoint = event.contactPoint();

    const horizontalImpulse = Math.hypot(contactNormal.x, contactNormal.z);
    if (horizontalImpulse < 0.1) return null;

    const knockDir = {x: contactNormal.x, z: contactNormal.z};
    const knockLen = Math.hypot(knockDir.x, knockDir.z);
    if (knockLen < 1e-4) return null;
    knockDir.x /= knockLen;
    knockDir.z /= knockLen;

    return {
        knockDir,
        impulse,
        contactPoint: contactPoint ? {x: contactPoint.x, y: contactPoint.y, z: contactPoint.z} : null,
        normal: {x: contactNormal.x, y: contactNormal.y, z: contactNormal.z},
    };
}

/**
 * Apply knockback to victim (bot or human)
 */
export function applyKnockback(victim, knockDir, force, upwardPop, isBot, applyBotKnockbackFn) {
    if (!victim || !victim.body || !victim.body.setLinvel) return false;

    const currentVel = victim.body.linvel();
    const knockVx = knockDir.x * force;
    const knockVz = knockDir.z * force;

    victim.body.setLinvel(
        {
            x: knockVx,
            y: currentVel.y + upwardPop,
            z: knockVz,
        },
        true
    );

    if (isBot && applyBotKnockbackFn) {
        applyBotKnockbackFn(victim.id, knockDir, force);
    }

    return true;
}

/**
 * Play impact sounds based on closing speed
 */
export function playImpactSounds(attacker, victim, closingSpeed, soundManager, playerGroupRef) {
    if (!soundManager || !playerGroupRef) return;

    const hitVol = computeHitVolume(closingSpeed);
    try {
        soundManager.playPositional("hit", playerGroupRef.current, hitVol, 5, 1.0, 50, false);
    } catch {}
}
