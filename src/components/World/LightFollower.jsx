import {useFrame, useThree} from "@react-three/fiber";
import {useRef} from "react";
import * as THREE from "three";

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
    const offset = new THREE.Vector3(50, 50, 50);
    const targetPos = new THREE.Vector3();
    const clampedTarget = new THREE.Vector3();
    const currentLightRef = useRef(null);
    const diagFrameRef = useRef(0);

    useFrame(() => {
        const light = lightRef?.current;
        if (!light) return;

        // Light remounted (e.g. shadow quality changed) -> clean up old target.
        if (currentLightRef.current !== light) {
            if (currentLightRef.current?.target?.parent === scene) {
                scene.remove(currentLightRef.current.target);
            }
            currentLightRef.current = light;

            // Force the shadow map render target to be recreated at the light's live
            // position. On a cold load the target can be allocated before the light is
            // positioned, leaving the floor sampling a map rendered from the origin.
            if (light.shadow?.map) {
                light.shadow.map.dispose();
                light.shadow.map = null;
            }
            if (light.shadow?.camera) {
                light.shadow.camera.updateProjectionMatrix();
            }
            light.shadow.needsUpdate = true;
            gl.shadowMap.needsUpdate = true;
        }

        // Ensure current light's target is in the scene so the light shines toward it.
        if (light.target.parent !== scene) {
            light.target.position.set(0, 0, 0);
            scene.add(light.target);
        }

        // Read the player's LIVE physics position from the shared Rapier rigid
        // body ref (created in GameCanvas, populated by PlayerController's
        // <RigidBody>, and read here every frame). Rapier's translation() returns
        // a vector with .x/.y/.z (NOT an array).
        let pos = new THREE.Vector3(0, 0, 0);
        const body = playerBodyRef?.current;
        if (body) {
            const t = body.translation();
            if (Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.z)) {
                pos.set(t.x, t.y, t.z);
            }
        }

        // Desired light position: player + fixed offset
        targetPos.copy(pos).add(offset);

        // Clamp the light position to a 240 m radius around the player (4x increase for better shadow coverage).
        const maxDistance = 240;
        const distance = pos.distanceTo(targetPos);
        if (distance > maxDistance) {
            const scale = maxDistance / distance;
            clampedTarget.copy(pos).addScaledVector(offset, scale);
            light.position.copy(clampedTarget);
        } else {
            light.position.copy(targetPos);
        }

        // Target the player directly so the shadow frustum centers on them.
        light.target.position.copy(pos);
        light.target.updateMatrixWorld(true);

        // Force material needsUpdate after light position is set,
        // so arena floor and other meshes sample the shadow map correctly.
        // This fixes the cold-load bug where floor shaders compile before
        // the light is active (shadows appear on lobby/platform but not arena floor).
        if (light.shadow?.needsUpdate !== undefined) {
            light.shadow.needsUpdate = true;
        }
        if (gl.shadowMap?.needsUpdate !== undefined) {
            gl.shadowMap.needsUpdate = true;
        }

        // Force a shadow-map refresh every frame so the floor always samples a map
        // rendered from the light's current position.
        gl.shadowMap.needsUpdate = true;
        light.shadow.needsUpdate = true;
    });

    return null;
}
