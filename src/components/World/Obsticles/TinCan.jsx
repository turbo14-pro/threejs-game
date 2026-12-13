import React, {useMemo, useRef, useCallback} from "react";
import * as THREE from "three";
import {useTexture} from "@react-three/drei";
import {useGameStore} from "../../../store/useGameStore";
import {useShallow} from "zustand/react/shallow";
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
 * The visual mesh follows the server-published position/rotation with interpolation.
 *
 * This component NO LONGER creates local Rapier physics bodies.
 * Physics is managed authoritatively by the server physics worker.
 *
 * @param tinCanId - Unique identifier for this tin can (required)
 * @param position - Initial position (used only for respawn if needed)
 * @param rotation - Initial rotation (used only for respawn if needed)
 * @param color - Color for the can's side material
 */
export function TinCanPhysics({tinCanId, position, rotation, color}) {
    // Look up this specific tin can by ID from the store
    const canState = useGameStore(useShallow((state) => state.tinCans?.[tinCanId]));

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

    // Interpolation refs for smooth remote movement
    const prevPosRef = useRef(null);
    const prevRotRef = useRef(null);
    const interpPosRef = useRef({x: pos.x, y: pos.y, z: pos.z});
    const interpRotRef = useRef([...rot]);

    // Interpolate position and rotation for smooth remote movement
    useFrame((state, delta) => {
        // On first frame, initialize interpolation refs
        if (!prevPosRef.current) {
            prevPosRef.current = {x: pos.x, y: pos.y, z: pos.z};
            prevRotRef.current = [...rot];
            interpPosRef.current = {x: pos.x, y: pos.y, z: pos.z};
            interpRotRef.current = [...rot];
            return;
        }

        // Detect if server sent a new position (position changed significantly)
        const posChanged =
            Math.abs(pos.x - prevPosRef.current.x) > 0.01 ||
            Math.abs(pos.y - prevPosRef.current.y) > 0.01 ||
            Math.abs(pos.z - prevPosRef.current.z) > 0.01;
        const rotChanged =
            Math.abs(rot[0] - prevRotRef.current[0]) > 0.01 ||
            Math.abs(rot[1] - prevRotRef.current[1]) > 0.01 ||
            Math.abs(rot[2] - prevRotRef.current[2]) > 0.01;

        if (posChanged || rotChanged) {
            // New snapshot received - start interpolating from previous to current
            prevPosRef.current = {x: interpPosRef.current.x, y: interpPosRef.current.y, z: interpPosRef.current.z};
            prevRotRef.current = [...interpRotRef.current];
        }

        // Interpolate towards current server position (snapshots come at ~30Hz)
        // Use a fixed interpolation factor for smooth movement
        const interpFactor = Math.min(delta * 30, 1); // 30Hz snapshots, so ~1 frame per snapshot
        interpPosRef.current.x = prevPosRef.current.x + (pos.x - prevPosRef.current.x) * interpFactor;
        interpPosRef.current.y = prevPosRef.current.y + (pos.y - prevPosRef.current.y) * interpFactor;
        interpPosRef.current.z = prevPosRef.current.z + (pos.z - prevPosRef.current.z) * interpFactor;

        interpRotRef.current[0] = prevRotRef.current[0] + (rot[0] - prevRotRef.current[0]) * interpFactor;
        interpRotRef.current[1] = prevRotRef.current[1] + (rot[1] - prevRotRef.current[1]) * interpFactor;
        interpRotRef.current[2] = prevRotRef.current[2] + (rot[2] - prevRotRef.current[2]) * interpFactor;
    });

    // Use interpolated position and rotation for rendering
    const renderPos = [interpPosRef.current.x, interpPosRef.current.y, interpPosRef.current.z];
    const renderRot = interpRotRef.current;

    return (
        <group position={renderPos} rotation={renderRot}>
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
