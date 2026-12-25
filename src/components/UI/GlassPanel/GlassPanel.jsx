import React, {useRef, useMemo, useEffect, useState} from "react";
import {useFrame, useThree} from "@react-three/fiber";
import {Html} from "@react-three/drei";
import * as THREE from "three";
import "./GlassPanel.css";

/**
 * GlassPanel - Native Three.js glass menu panel using meshPhysicalMaterial with transmission
 * Replaces DOM-based GlassSurface + vanilla-tilt + @imsvidskiy/glass-surface stack
 *
 * Props:
 * - children: React.ReactNode - Menu content to render inside the panel
 * - isOpen: boolean - Whether the panel is visible
 * - onClose: () => void - Callback when panel closes (e.g., backdrop click)
 * - width?: number - Panel width in world units (default: 4)
 * - height?: number - Panel height in world units (default: auto based on content)
 * - maxWidth?: number - Maximum panel width (default: 6)
 * - maxHeight?: number - Maximum panel height (default: 8)
 * - borderRadius?: number - Border radius in world units (default: 0.15)
 * - distance?: number - Distance from camera (default: 5)
 * - tiltIntensity?: number - Mouse/gyro tilt intensity in degrees (default: 15)
 * - tiltSpeed?: number - Tilt transition speed (default: 0.1)
 * - enableFloat?: boolean - Enable subtle floating animation when idle (default: true)
 * - floatSpeed?: number - Floating animation speed (default: 0.5)
 * - floatAmplitude?: number - Floating amplitude in degrees (default: 2)
 */
export default function GlassPanel({
    children,
    isOpen = true,
    onClose,
    width = 4,
    height,
    maxWidth = 6,
    maxHeight = 8,
    _borderRadius = 0.15,
    distance = 5,
    tiltIntensity = 15,
    tiltSpeed = 0.1,
    enableFloat = true,
    floatSpeed = 0.5,
    floatAmplitude = 2,
    menuRef,
}) {
    const {camera, gl} = useThree();
    const panelRef = useRef(null);
    const groupRef = useRef(null);
    const contentGroupRef = useRef(null);

    // State for tilt
    const [targetRotation, setTargetRotation] = useState({x: 0, y: 0, baseX: 0, baseY: 0});
    const [currentRotation, setCurrentRotation] = useState({x: 0, y: 0});
    const [isHovering, setIsHovering] = useState(false);
    const [lastPointerPosition, setLastPointerPosition] = useState({x: 0, y: 0});

    // Glass material with transmission (from Arena.jsx reference)
    const glassMaterial = useMemo(
        () => ({
            color: "#ffffff",
            metalness: 0,
            roughness: 0,
            transmission: 0.9,
            thickness: 1.5,
            ior: 1.8,
            attenuationColor: "#011a29",
            attenuationDistance: 1,
            clearcoat: 1,
            clearcoatRoughness: 0,
            envMapIntensity: 1,
            transparent: true,
            opacity: 0.3,
            side: 2, // DoubleSide
        }),
        []
    );

    // Calculate panel dimensions based on content
    const panelWidth = useMemo(() => Math.min(width, maxWidth), [width, maxWidth]);
    const panelHeight = useMemo(
        () => Math.min(height || panelWidth * 0.75, maxHeight),
        [height, panelWidth, maxHeight]
    );
    const panelDepth = 0.1; // Thickness of the glass box

    // Camera-following logic: position panel in front of camera
    useFrame((state, _delta) => {
        if (!groupRef.current || !groupRef.current.position || !camera) return;

        // Get camera world position and rotation
        const cameraWorldPosition = new THREE.Vector3();
        camera.getWorldPosition(cameraWorldPosition);

        const cameraWorldQuaternion = new THREE.Quaternion();
        camera.getWorldQuaternion(cameraWorldQuaternion);

        // Calculate position: in front of camera at specified distance
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cameraWorldQuaternion);
        const targetPosition = cameraWorldPosition.clone().add(forward.multiplyScalar(distance));

        // Smoothly interpolate position
        groupRef.current.position.lerp(targetPosition, 0.15);

        // Make panel face camera (billboard)
        groupRef.current.quaternion.slerp(cameraWorldQuaternion, 0.15);

        // Apply tilt rotation on top of camera-facing orientation
        if (panelRef.current) {
            // Smooth rotation interpolation
            setCurrentRotation((prev) => ({
                x: prev.x + (targetRotation.x - prev.x) * tiltSpeed,
                y: prev.y + (targetRotation.y - prev.y) * tiltSpeed,
            }));

            // Apply tilt as local rotation (multiply with camera quaternion)
            // Convert tilt from world space to camera local space
            const tiltEuler = new THREE.Euler(
                THREE.MathUtils.degToRad(currentRotation.x),
                THREE.MathUtils.degToRad(currentRotation.y),
                0,
                "XYZ"
            );
            // Transform tilt from world space to camera local space
            const tiltQuaternion = new THREE.Quaternion().setFromEuler(tiltEuler);
            tiltQuaternion.multiply(cameraWorldQuaternion.clone().invert());
            // Combine camera-facing quaternion with tilt
            const combinedQuaternion = cameraWorldQuaternion.clone().multiply(tiltQuaternion);
            panelRef.current.quaternion.copy(combinedQuaternion);

            // Also apply to content group so HTML follows the tilt
            if (contentGroupRef.current) {
                contentGroupRef.current.quaternion.copy(combinedQuaternion);
            }
        }

        // Floating animation when not hovering - use oscillation, not accumulation
        if (enableFloat && !isHovering && panelRef.current) {
            const time = state.clock.getElapsedTime();
            const floatX = Math.sin(time * floatSpeed * 0.7) * floatAmplitude;
            const floatY = Math.cos(time * floatSpeed * 1.1) * floatAmplitude * 0.7;

            // Set floating as absolute oscillation on top of target rotation
            // This replaces the target rotation's floating component each frame
            setTargetRotation((prev) => ({
                x: (prev.baseX || 0) + floatX,
                y: (prev.baseY || 0) + floatY,
                baseX: prev.baseX !== undefined ? prev.baseX : prev.x,
                baseY: prev.baseY !== undefined ? prev.baseY : prev.y,
            }));
        } else if (isHovering) {
            // Clear floating when hovering - preserve base rotation
            setTargetRotation((prev) => {
                if (prev.baseX !== undefined || prev.baseY !== undefined) {
                    return {
                        x: prev.baseX,
                        y: prev.baseY,
                        baseX: prev.baseX,
                        baseY: prev.baseY,
                    };
                }
                return prev;
            });
        }
    });

    // Handle mouse move for tilt - tracks mouse position even when not moving
    const handlePointerMove = (event) => {
        if (!groupRef.current) return;

        // Normalize pointer to -1 to 1 range
        const rect = gl.domElement.getBoundingClientRect();
        const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        // Store the last pointer position for continuous tilt
        setLastPointerPosition({x, y});
    };

    // Effective tilt intensity: 5deg when hovering, 15deg otherwise
    const effectiveTiltIntensity = isHovering ? 5 : tiltIntensity;

    useEffect(() => {
        if (!groupRef.current || !lastPointerPosition.current) return;

        const pointer = lastPointerPosition.current;

        // Calculate target rotation based on pointer position
        // Invert Y because screen Y is down, but rotation X is up
        // Preserve base rotation for floating
        setTargetRotation((prev) => ({
            ...prev,
            x: (prev.baseX || 0) - pointer.y * effectiveTiltIntensity,
            y: (prev.baseY || 0) + pointer.x * effectiveTiltIntensity,
        }));
    }, [isHovering]);

    // Handle pointer enter/leave for hover state
    const handlePointerEnter = () => {
        setIsHovering(true);
        // Store current mouse position when hovering starts
        setLastPointerPosition({x: 0, y: 0});
    };
    const handlePointerLeave = () => setIsHovering(false);

    // Attach/remove pointer event listeners
    useEffect(() => {
        if (isOpen) {
            window.addEventListener("pointermove", handlePointerMove);
            return () => window.removeEventListener("pointermove", handlePointerMove);
        }
    }, [isOpen]);

    // Entrance/exit animation
    const [scale, setScale] = useState(isOpen ? 1 : 0);
    const [opacity, setOpacity] = useState(isOpen ? 1 : 0);

    useEffect(() => {
        if (isOpen) {
            setScale(1);
            setOpacity(1);
        } else {
            setScale(0.9);
            setOpacity(0);
        }
    }, [isOpen]);

    return (
        <group ref={groupRef} scale={scale} opacity={opacity}>
            {/* Glass panel mesh - box with thickness for sides */}
            <mesh
                ref={panelRef}
                receiveShadow
                castShadow
                onPointerOver={handlePointerEnter}
                onPointerOut={handlePointerLeave}
                onClick={onClose}>
                <boxGeometry args={[panelWidth, panelHeight, panelDepth, 1, 1, 1]} />
                <meshPhysicalMaterial {...glassMaterial} />
            </mesh>

            {/* Content group that follows the panel's tilt */}
            <group ref={contentGroupRef}>
                {/* Content rendered via Html from drei - positioned just in front of the glass */}
                <Html
                    ref={menuRef}
                    transform
                    sprites
                    distanceFactor={3}
                    zIndexRange={[100, 200]}
                    onPointerOver={handlePointerEnter}
                    onPointerOut={handlePointerLeave}
                    style={{
                        width: `${panelWidth * 150}px`,
                        height: `${panelHeight * 150}px`,
                        pointerEvents: "auto",
                        transform: `translateZ(${panelDepth}px)`, // Position in front of glass front face
                    }}>
                    <div className="glass-panel__content">{children}</div>
                </Html>
            </group>

            {/* Backdrop for click-to-close */}
            {onClose && (
                <mesh onClick={onClose} onPointerOver={handlePointerEnter} onPointerOut={handlePointerLeave}>
                    <planeGeometry args={[panelWidth, panelHeight]} />
                    <meshBasicMaterial transparent opacity={0} />
                </mesh>
            )}
        </group>
    );
}
