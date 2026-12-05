import React, {useMemo, useRef, useCallback} from "react";
import * as THREE from "three";
import {useTexture} from "@react-three/drei";
import {useGameStore} from "../../../store/useGameStore";
import {soundManager} from "../../../utils/SoundManager";
import {useFrame} from "@react-three/fiber";

useTexture.preload("materials/sonicboom-beans.webp");

/**
 * TinCan obstacle – a cylinder with a label texture on its side and metallic caps.
 * A random colour is applied beneath the label for visual variety.
 */
export function TinCan({position, rotation, color}) {
    // Load the label texture (beans logo). FlipY is false because the texture is already oriented.
    const labelTex = useTexture("materials/sonicboom-beans.webp");
    labelTex.flipY = false;
    labelTex.repeat.x = -1;
    labelTex.offset.x = 1;

    // Random side colour (the colour that shows under the transparent label).
    const sideColor = useMemo(() => new THREE.Color(color), [color]);

    // Materials – side material uses the label texture composited over the opaque colour.
    const sideMaterial = useMemo(
        () => (
            <meshStandardMaterial
                color={sideColor}
                map={labelTex}
                metalness={0.2}
                roughness={0.5}
                onBeforeCompile={(shader) => {
                    // Prevent standard colour multiplication by vColor in colour_fragment
                    shader.fragmentShader = shader.fragmentShader.replace(
                        "#include <color_fragment>",
                        "// Mixing handled in map_fragment"
                    );

                    // Inject compositing logic at map_fragment inclusion point:
                    // The texture's alpha defines where the label shows through;
                    // the solid colour fills the transparent areas.
                    shader.fragmentShader = shader.fragmentShader.replace(
                        "#include <map_fragment>",
                        `
            #if defined( USE_MAP )
              vec4 logoTexel = texture2D( map, vMapUv );
            #else
              vec4 logoTexel = vec4( 0.0 );
            #endif

            vec3 finalBase = diffuseColor.rgb;
            #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
              finalBase = vColor.rgb;
            #endif

            // Mix: label over opaque colour
            diffuseColor.rgb = mix( finalBase, logoTexel.rgb, logoTexel.a );
            diffuseColor.a = 1.0;
            `
                    );
                }}
            />
        ),
        [sideColor, labelTex]
    );

    const metalMaterial = useMemo(
        () => <meshStandardMaterial color="#e0e0e0" metalness={0.9} roughness={0.15} envMapIntensity={2} />,
        []
    );

    // Approximate tin‑can dimensions.
    const radius = 3.6; // half‑width
    const height = 10;

    // Concave dome cap – real tin lids press inward with a raised lip around the edge.
    const capGeometry = useMemo(() => {
        // Sphere section → flattened → flipped Y → concave
        const geo = new THREE.SphereGeometry(radius, 32, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            // Flatten to 6% and negate Y so dome goes inward (concave)
            pos.setY(i, -pos.getY(i) * 0.06);
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
        return geo;
    }, [radius]);

    // Raised lip ring around the cap edge
    const lipGeometry = useMemo(() => {
        return new THREE.TorusGeometry(radius, 0.1, 8, 32);
    }, [radius]);

    return (
        <group position={position} rotation={rotation}>
            {/* Side surface */}
            <mesh geometry={new THREE.CylinderGeometry(radius, radius, height, 32, 1, true)} castShadow receiveShadow>
                {sideMaterial}
            </mesh>
            {/* Top cap – concave dome + lip ring */}
            <group position={[0, height / 2, 0]}>
                <mesh geometry={capGeometry} castShadow receiveShadow>
                    {metalMaterial}
                </mesh>
                <mesh geometry={lipGeometry} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
                    {metalMaterial}
                </mesh>
            </group>
            {/* Bottom cap – concave dome flipped + lip ring */}
            <group position={[0, -height / 2, 0]}>
                <mesh geometry={capGeometry} rotation={[Math.PI, 0, 0]} castShadow receiveShadow>
                    {metalMaterial}
                </mesh>
                <mesh geometry={lipGeometry} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
                    {metalMaterial}
                </mesh>
            </group>
        </group>
    );
}

/**
 * TinCanPhysics – renders a TinCan obstacle using server-authoritative state.
 * Reads TinCan state from the game store (set by the server physics worker).
 * The visual mesh follows the server-published position/rotation.
 *
 * This component NO LONGER creates local Rapier physics bodies.
 * Physics is managed authoritatively by the server physics worker.
 *
 * @param position - Initial position (used only for respawn if needed)
 * @param rotation - Initial rotation (used only for respawn if needed)
 * @param color - Color for the can's side material
 */
export function TinCanPhysics({position, rotation, color}) {
    const store = useGameStore((state) => ({
        tinCans: state.tinCans,
        setTinCans: state.setTinCans,
        updateTinCan: state.updateTinCan,
        removeTinCan: state.removeTinCan,
    }));

    // Visual TinCan mesh - follows server-authoritative state
    // Position and rotation come from the store, updated via snapshots
    const {tinCans, setTinCans, updateTinCan, removeTinCan} = store;

    // If no state yet, we'll render nothing until server sends state
    if (!tinCans || tinCans.size === 0) {
        return null;
    }

    // Find the can state - try various key formats
    // Keys are: numeric id (from Arena), or tinCan_<random> format
    let canState = null;
    for (const [key, value] of tinCans) {
        // Try matching by position or just take first can
        canState = value;
        break;
    }

    // If no state yet, we'll render nothing until server sends state
    if (!canState) {
        return null;
    }

    const {pos, rot, vel, isGrounded, color: canColor, spawnPos} = canState;

    // Use the can's color from server state, or fall back to the prop
    const sideColor = canColor || new THREE.Color(color);

    // Materials – side material uses the label texture composited over the opaque colour.
    const labelTex = useTexture("materials/sonicboom-beans.webp");
    labelTex.flipY = false;
    labelTex.repeat.x = -1;
    labelTex.offset.x = 1;

    const sideColorTHREE = useMemo(() => new THREE.Color(sideColor), [sideColor]);

    const sideMaterial = useMemo(
        () => (
            <meshStandardMaterial
                color={sideColorTHREE}
                map={labelTex}
                metalness={0.2}
                roughness={0.5}
                onBeforeCompile={(shader) => {
                    // Prevent standard colour multiplication by vColor in colour_fragment
                    shader.fragmentShader = shader.fragmentShader.replace(
                        "#include <color_fragment>",
                        "// Mixing handled in map_fragment"
                    );

                    // Inject compositing logic at map_fragment inclusion point:
                    // The texture's alpha defines where the label shows through;
                    // the solid colour fills the transparent areas.
                    shader.fragmentShader = shader.fragmentShader.replace(
                        "#include <map_fragment>",
                        `
            #if defined( USE_MAP )
              vec4 logoTexel = texture2D( map, vMapUv );
            #else
              vec4 logoTexel = vec4( 0.0 );
            #endif

            vec3 finalBase = diffuseColor.rgb;
            #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
              finalBase = vColor.rgb;
            #endif

            // Mix: label over opaque colour
            diffuseColor.rgb = mix( finalBase, logoTexel.rgb, logoTexel.a );
            diffuseColor.a = 1.0;
            `
                    );
                }}
            />
        ),
        [sideColorTHREE, labelTex]
    );

    const metalMaterial = useMemo(
        () => <meshStandardMaterial color="#e0e0e0" metalness={0.9} roughness={0.15} envMapIntensity={2} />,
        []
    );

    // Approximate tin‑can dimensions.
    const radius = 3.6; // half‑width
    const height = 10;

    // Concave dome cap – real tin lids press inward with a raised lip around the edge.
    const capGeometry = useMemo(() => {
        // Sphere section → flattened → flipped Y → concave
        const geo = new THREE.SphereGeometry(radius, 32, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            // Flatten to 6% and negate Y so dome goes inward (concave)
            pos.setY(i, -pos.getY(i) * 0.06);
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
        return geo;
    }, [radius]);

    // Raised lip ring around the cap edge
    const lipGeometry = useMemo(() => {
        return new THREE.TorusGeometry(radius, 0.1, 8, 32);
    }, [radius]);

    // Update server state periodically or on respawn
    useFrame(() => {
        // Could send respawn requests to server, but for now
        // the server manages all TinCan state authoritatively
    });

    return (
        <group position={pos} rotation={rot}>
            {/* Side surface */}
            <mesh geometry={new THREE.CylinderGeometry(radius, radius, height, 32, 1, true)} castShadow receiveShadow>
                {sideMaterial}
            </mesh>
            {/* Top cap – concave dome + lip ring */}
            <group position={[0, height / 2, 0]}>
                <mesh geometry={capGeometry} castShadow receiveShadow>
                    {metalMaterial}
                </mesh>
                <mesh geometry={lipGeometry} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
                    {metalMaterial}
                </mesh>
            </group>
            {/* Bottom cap – concave dome flipped + lip ring */}
            <group position={[0, -height / 2, 0]}>
                <mesh geometry={capGeometry} rotation={[Math.PI, 0, 0]} castShadow receiveShadow>
                    {metalMaterial}
                </mesh>
                <mesh geometry={lipGeometry} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
                    {metalMaterial}
                </mesh>
            </group>
        </group>
    );
}
