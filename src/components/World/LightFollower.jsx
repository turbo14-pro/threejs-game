import {useFrame, useThree} from "@react-three/fiber";
import {useRef} from "react";
import * as THREE from "three";
import {debugLog} from "../../utils/debugLog.js";

// Helper to convert live Rapier translation proxy to plain numbers
// (same pattern used in PlayerController.jsx)
function snapTranslation(t) {
    try {
        if (!t) return null;
        const x = Number(t.x),
            y = Number(t.y),
            z = Number(t.z);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
        return {x, y, z};
    } catch {
        return null;
    }
}

debugLog("lights", "LightFollower loaded");

/**
 * LightFollower
 *
 * Keeps the scene's directional (sun) light positioned 50 m above and 50 m
 * north-east of the player. If that desired position would fall outside a
 * 50 m radius around the player, the offset is scaled down so the light
 * stays exactly on the 50 m sphere.
 *
 * The shadow camera is also refreshed each frame so shadows follow the player
 * correctly across height changes and lateral movement.
 *
 * Handles light remounts (triggered by shadow quality key changes) by
 * removing the previous light's target from the scene.
 *
 * @param {{lightRef: import("react").RefObject<import("three").DirectionalLight>,
 *         playerBodyRef: import("react").RefObject<RigidBody>}} props
 *        `lightRef` points at the shadow-casting directional light to drive.
 *        `playerBodyRef` ref to the player's Rapier RigidBody (used for direct
 *        physics position instead of store read to avoid selector staleness).
 * @returns {null} This component renders no scene objects.
 */
export default function LightFollower({lightRef, playerBodyRef}) {
    const scene = useThree((state) => state.scene);
    const gl = useThree((state) => state.gl);
    const offset = new THREE.Vector3(5, 50, 30);
    const targetPos = new THREE.Vector3();
    const clampedTarget = new THREE.Vector3();
    const currentLightRef = useRef(null);
    const prevPosRef = useRef(new THREE.Vector3(0, 0, 0));

    useFrame(() => {
        const light = lightRef?.current;
        if (!light) return;

        // Light remounted (e.g. shadow quality changed) -> clean up old target.
        if (currentLightRef.current !== light) {
            if (currentLightRef.current?.target?.parent === scene) {
                scene.remove(currentLightRef.current.target);
            }
            currentLightRef.current = light;

            // Cold-load vs HMR difference: on a fresh page load the shadow camera's
            // projection/render target isn't guaranteed to be initialized on the first
            // frame (props are applied during commit, but the first shadow render can be
            // skipped while gl.shadowMap.enabled is still false). An HMR save re-applies
            // the shadow props and forces a refresh, which is why shadows only appear
            // after an edit. Force the same initialization here so a cold load matches.
            if (light.shadow?.camera) {
                light.shadow.camera.updateProjectionMatrix();
                light.shadow.needsUpdate = true;
            }
            gl.shadowMap.autoUpdate = true;
            gl.shadowMap.needsUpdate = true;
        }

        // Ensure current light's target is in the scene so the light shines toward it.
        if (light.target.parent !== scene) {
            light.target.position.set(0, 0, 0);
            scene.add(light.target);
        }

        // PRIMARY: Read player position from the Rapier physics body.
        // This bypasses store timing issues and gets the actual physics position
        // directly from the rigid body, updated every frame by the physics engine.
        let pos = new THREE.Vector3(0, 0, 0);
        if (playerBodyRef?.current) {
            const translation = snapTranslation(playerBodyRef.current.translation());
            if (translation) {
                pos = new THREE.Vector3(translation.x, translation.y, translation.z);
            }
        }

        // Desired light position: player + fixed offset
        targetPos.copy(pos).add(offset);

        // Clamp the light position to a 50 m radius around the player.
        const maxDistance = 50; // 50 m north-east + 50 m up = ~100 m diagonal
        const distance = pos.distanceTo(targetPos);
        if (distance > 50) {
            const scale = maxDistance / distance;
            const scaledOffset = new THREE.Vector3(offset.x * scale, offset.y * scale, offset.z * scale);

            //clampedTarget.copy(pos).addScaledVector(offset, maxDistance / distance);
            clampedTarget.copy(pos).add(scaledOffset);
            light.position.copy(clampedTarget);
            debugLog("lights", "Light moved! light.position =", {
                x: light.position.x.toFixed(2),
                y: light.position.y.toFixed(2),
                z: light.position.z.toFixed(2),
            });
        } else {
            light.position.copy(targetPos);
        }

        // Target the player directly so the shadow frustum centers on them.
        light.target.position.copy(pos);
        light.target.updateMatrixWorld(true);

        // Force the shadow map to re-render every frame. The light (and its shadow
        // camera) move with the player, so the cached shadow map is only valid for the
        // position it was first rendered at. Relying on autoUpdate alone leaves a stale
        // map after the player changes height (e.g. jumping from the lobby platform down
        // to the arena floor): the floor then shows no shadows until the map is
        // regenerated. Flagging needsUpdate every frame guarantees the floor always
        // samples a shadow map rendered from the light's current position.
        gl.shadowMap.needsUpdate = true;

        // Only log when light position changes (compare with previous frame)
        const prevPos = prevPosRef.current;
        const hasMoved = pos.distanceTo(prevPos) > 0.01;

        if (hasMoved) {
            debugLog("lights", "Light moved! pos=", {
                x: pos.x.toFixed(2),
                y: pos.y.toFixed(2),
                z: pos.z.toFixed(2),
            });
            // Update previous position
            prevPos.copy(pos);
        }

        if (light.shadow?.camera) {
            light.shadow.camera.updateProjectionMatrix();
            light.shadow.camera.updateMatrixWorld(true);
        }
    });

    return null;
}
