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
 * - distance?: number - Distance from camera (default: 3)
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
    distance = 3,
    tiltIntensity = 15,
    tiltSpeed = 0.1,
    enableFloat = true,
    floatSpeed = 0.5,
    floatAmplitude = 2,
}) {
    const {camera, gl} = useThree();
    const panelRef = useRef(null);
    const contentRef = useRef(null);
    const groupRef = useRef(null);

    // State for tilt
    const [targetRotation, setTargetRotation] = useState({x: 0, y: 0});
    const [currentRotation, setCurrentRotation] = useState({x: 0, y: 0});
    const [isHovering, setIsHovering] = useState(false);

    // Glass material with transmission (from Arena.jsx reference)
    const glassMaterial = useMemo(() => ({
        color: "#ffffff",
        metalness: 0.1,
        roughness: 0.1,
        transmission: 0.9,
        thickness: 0.5,
        ior: 1.2,
        attenuationColor: "#f0f0f0",
        attenuationDistance: 1,
        clearcoat: 1,
        clearcoatRoughness: 0,
        envMapIntensity: 1,
        transparent: true,
        opacity: 1,
        side: 2, // DoubleSide
    }), []);

    // Calculate panel dimensions based on content
    const panelWidth = useMemo(() => Math.min(width, maxWidth), [width, maxWidth]);
    const panelHeight = useMemo(() => Math.min(height || panelWidth * 0.75, maxHeight), [height, panelWidth, maxHeight]);

    // Camera-following logic: position panel in front of camera
    useFrame((state, _delta) => {
        if (!groupRef.current || !camera) return;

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
            setCurrentRotation(prev => ({
                x: prev.x + (targetRotation.x - prev.x) * tiltSpeed,
                y: prev.y + (targetRotation.y - prev.y) * tiltSpeed,
            }));

            // Apply tilt as local rotation (multiply with camera quaternion)
            const tiltQuaternion = new THREE.Quaternion().setFromEuler(
                new THREE.Euler(
                    THREE.MathUtils.degToRad(currentRotation.x),
                    THREE.MathUtils.degToRad(currentRotation.y),
                    0
                )
            );
            // Combine camera-facing quaternion with tilt
            panelRef.current.quaternion.copy(cameraWorldQuaternion).multiply(tiltQuaternion);
        }

        // Floating animation when not hovering
        if (enableFloat && !isHovering && panelRef.current) {
            const time = state.clock.getElapsedTime();
            const floatX = Math.sin(time * floatSpeed * 0.7) * floatAmplitude;
            const floatY = Math.cos(time * floatSpeed * 1.1) * floatAmplitude * 0.7;

            // Add floating to target rotation (small additive)
            setTargetRotation(prev => ({
                x: prev.x + floatX * 0.02,
                y: prev.y + floatY * 0.02,
            }));
        }
    });

    // Handle mouse move for tilt
    const handlePointerMove = (event) => {
        if (!groupRef.current) return;

        // Normalize pointer to -1 to 1 range
        const rect = gl.domElement.getBoundingClientRect();
        const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        // Calculate target rotation based on pointer position
        // Invert Y because screen Y is down, but rotation X is up
        setTargetRotation({
            x: -y * tiltIntensity,
            y: x * tiltIntensity,
        });
    };

    // Handle pointer enter/leave for hover state
    const handlePointerEnter = () => setIsHovering(true);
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

    if (!isOpen && opacity === 0) return null;

    return (
        <group ref={groupRef} scale={scale} opacity={opacity}>
            {/* Glass panel mesh */}
            <mesh
                ref={panelRef}
                receiveShadow
                castShadow
                onPointerOver={handlePointerEnter}
                onPointerOut={handlePointerLeave}
                onClick={onClose}
            >
                <planeGeometry args={[panelWidth, panelHeight, 32, 32]} />
                <meshPhysicalMaterial {...glassMaterial} />
            </mesh>

            {/* Content rendered via Html from drei */}
            <Html
                ref={contentRef}
                transform
                sprites
                distanceFactor={10}
                zIndexRange={[100, 200]}
                onPointerOver={handlePointerEnter}
                onPointerOut={handlePointerLeave}
            >
                <div
                    className="glass-panel__content"
                    style={{
                        width: `${panelWidth * 100}px`,
                        height: `${panelHeight * 100}px`,
                        pointerEvents: "auto",
                    }}
                >
                    {children}
                </div>
            </Html>

            {/* Backdrop for click-to-close */}
            {onClose && (
                <mesh
                    onClick={onClose}
                    onPointerOver={handlePointerEnter}
                    onPointerOut={handlePointerLeave}
                >
                    <planeGeometry args={[panelWidth * 2, panelHeight * 2]} />
                    <meshBasicMaterial transparent opacity={0} />
                </mesh>
            )}
        </group>
    );
}