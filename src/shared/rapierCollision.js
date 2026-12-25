/**
 * Rapier collision adapter — bridges Rapier collision events to pure CollisionHandler logic.
 * Performs WASM snapshot + NaN guard + userData validation, then delegates to CollisionHandler.
 * Collision callbacks must never crash the frame.
 */

import {handleCollision as handleCollisionShared} from "./CollisionHandler.js";

/**
 * Handle a Rapier collision event by delegating to CollisionHandler's pure functions.
 * @param {Object} event - Rapier collision event
 * @param {Object} params
 * @param {Object} params.rigidBodyRef - Local player's rigid body ref
 * @param {Object} params.slideState - Ref with isSliding
 * @param {Object} params.worldVelocityRef - Ref with current world velocity
 * @param {Object} params.powerUp - Current power-up
 * @param {Object} params.playerGroupRef - Player group ref
 * @param {Object} params.slideStateRef - Slide state ref
 * @param {Object} params.world - Rapier world
 * @param {Object} params.soundManager - Sound manager
 * @param {Function} params.triggerRipple - Screen ripple effect
 * @param {Function} params.triggerSlideImpact - Slide impact glitch
 * @param {Function} params.addShockwave - World shockwave
 * @param {Function} params.sendUpdate - Network broadcast
 * @param {Object} params.PLAYER_BASELINE - Config constants
 * @param {Function} params.getPowerUpEffect - Power-up effect getter
 * @param {Function} params.applyBotKnockback - Bot knockback function
 * @param {Function} params.damageBot - Bot damage function
 * @param {Function} params.getBotVelocity - Get bot velocity
 * @param {Object} params.BOT_COMBAT - Bot combat config
 * @param {Object} params.impactTracker - Set for deduplication
 * @returns {Object|null} Collision result or null if skipped
 */
export function handleRapierCollision(event, params) {
    try {
        if (!params.rigidBodyRef?.current) return null;

        const other = event.other?.rigidBody;
        if (!other || !other.userData) return null;

        const isPlayer = other.userData?.type === "player";
        const isBot = other.userData?.type === "bot-player";
        const isTinCan = other.userData?.type === "tinCan";
        if (!isPlayer && !isBot && !isTinCan) return null;

        // Snapshot WASM refs ONCE into plain numbers
        let attackerSnap, victimSnap, attackerVelSnap;
        try {
            const a = params.rigidBodyRef.current.translation();
            const v = other.translation();
            const av = other.linvel();
            if (![a.x, a.y, a.z, v.x, v.y, v.z, av.x, av.z].every(Number.isFinite)) return null;
            attackerSnap = {x: a.x, y: a.y, z: a.z};
            victimSnap = {x: v.x, y: v.y, z: v.z};
            attackerVelSnap = {x: av.x, z: av.z};
        } catch {
            return null;
        }

        return handleCollisionShared({
            event,
            attacker: {
                id: "local",
                body: params.rigidBodyRef.current,
                sliding: params.slideState?.current?.isSliding ?? false,
                velocity: params.worldVelocityRef?.current,
                powerUp: params.powerUp,
                playerGroupRef: params.playerGroupRef,
                slideStateRef: params.slideStateRef,
            },
            victim: {
                id: other.userData?.id,
                body: other,
                sliding: other.userData?.isSliding,
                velocity: attackerVelSnap,
                isBot,
                isTinCan,
                playerGroupRef: null,
                rigidBodyRef: {current: other},
            },
            world: params.world,
            soundManager: params.soundManager,
            triggerRipple: params.triggerRipple,
            triggerSlideImpact: params.triggerSlideImpact,
            addShockwave: params.addShockwave,
            sendUpdate: params.sendUpdate,
            PLAYER_BASELINE: params.PLAYER_BASELINE,
            getPowerUpEffect: params.getPowerUpEffect,
            applyBotKnockback: params.applyBotKnockback,
            damageBot: params.damageBot,
            getBotVelocity: params.getBotVelocity,
            BOT_COMBAT: params.BOT_COMBAT,
            victimBodyRef: {current: other},
            victimPlayerGroupRef: params.playerGroupRef,
            impactTracker: params.impactTracker,
        });
    } catch {
        /* collision callbacks must never crash the frame */
        return null;
    }
}
