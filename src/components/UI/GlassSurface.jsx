import React, {useEffect, useRef, useMemo, useCallback} from "react";
import VanillaTilt from "vanilla-tilt";
import "./GlassSurface.css";
import {GlassSurface as BaseGlassSurface} from "@imsvidskiy/glass-surface-react";

/**
 * GlassSurface component - wraps the local @imsvidskiy/glass-surface-react
 * Uses vanilla-tilt.js for tilt functionality
 *
 * Props:
 * - width: number (optional - omit to let CSS control width)
 * - height: number (optional - omit to let CSS control height)
 * - borderRadius: number (required)
 * - distortionScale: number (required)
 * - displace: number (required)
 * - backgroundOpacity: number (required)
 * - backdrop?: React.ReactElement (optional)
 * - borderWidth?: number (optional)
 * - brightness?: number (optional)
 * - opacity?: number (optional)
 * - blur?: number (optional)
 * - saturation?: number (optional)
 * - redOffset?: number (optional)
 * - greenOffset?: number (optional)
 * - blueOffset?: number (optional)
 * - refraction?: boolean (optional)
 * - renderer?: 'auto' | 'webgl' | 'svg' (optional)
 * - children?: React.ReactNode (optional)
 * - maxTilt?: number (optional, default 35) - maximum tilt in degrees
 * - maxTiltHover?: number (optional, default 3) - maximum tilt when hovering over glass
 * - speed?: number (optional, default 300) - transition speed in ms
 * - floatSpeed?: number (optional, default 0.15) - speed of floating animation (degrees per second)
 * - floatAmplitude?: number (optional, default 3) - amplitude of floating animation in degrees
 * - dynamicDisplaceSrc?: string (optional) - URL for dynamic displacement backdrop
 * - sheen?: boolean (optional, default true) - enable sheen/reflection overlay
 * - sheenColor?: string (optional, default 'rgba(255,255,255,0.15)') - color of the sheen gradient
 * - sheenAngle?: number (optional, default 120) - angle of the sheen gradient in degrees
 */
export default function GlassSurface({
    width,
    height,
    borderRadius,
    distortionScale,
    displace,
    backgroundOpacity,
    backdrop,
    borderWidth,
    brightness,
    opacity,
    blur,
    saturation,
    redOffset,
    greenOffset,
    blueOffset,
    refraction = true,
    renderer = "auto",
    children = null,
    dynamicDisplaceSrc,
    style,
    className,
    maxTilt = 35,
    maxTiltHover = 3,
    speed = 100,
    floatSpeed = 0.15,
    floatAmplitude = 3,
    sheen = true,
    sheenColor = "rgba(255,255,255,0.15)",
    sheenAngle = 120,
}) {
    // Memoize backdrop to prevent re-creation on every render
    const finalBackdrop = useMemo(() => {
        if (dynamicDisplaceSrc) {
            return <img src={dynamicDisplaceSrc} width="100%" height="100%" style={{objectFit: "cover"}} />;
        }
        return backdrop;
    }, [dynamicDisplaceSrc, backdrop]);

    // Default to fluid dimensions so CSS controls sizing; base component would otherwise emit 200x80 inline.
    const resolvedWidth = width ?? "100%";
    const resolvedHeight = height ?? "auto";

    const surfaceRef = useRef(null);
    const tiltRef = useRef(null);
    const floatRafRef = useRef(null);
    const isHoveringRef = useRef(false);
    const isTouchDeviceRef = useRef(false);

    // Initialize vanilla-tilt
    useEffect(() => {
        // Respect prefers-reduced-motion
        const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (prefersReduced) return;

        const card = surfaceRef.current?.querySelector(".glass-surface");
        const content = surfaceRef.current?.querySelector(".glass-surface__content");
        if (!card || !content) return;

        // Detect touch device
        isTouchDeviceRef.current = "ontouchstart" in window || navigator.maxTouchPoints > 0;

        // Initialize vanilla-tilt with full-page listening so tilt works everywhere in window
        tiltRef.current = VanillaTilt.init(card, {
            max: maxTilt,
            speed: speed,
            glare: false,
            "max-glare": 0,
            scale: 1,
            perspective: 1000,
            easing: "cubic-bezier(.03,.98,.52,.99)",
            transition: true,
            reset: true,
            reverse: false,
            gyroscope: true,
            gyroscopeMinAngleX: -45,
            gyroscopeMaxAngleX: 45,
            gyroscopeMinAngleY: -45,
            gyroscopeMaxAngleY: 45,
            "full-page-listening": true, // Track mouse across entire page
        });

        // Handle hover state on CONTENT (not glass surface) for reduced tilt
        let isContentHovered = false;

        const handleContentMouseEnter = () => {
            isContentHovered = true;
            if (tiltRef.current) {
                tiltRef.current.updateSettings({max: maxTiltHover});
            }
        };

        const handleContentMouseLeave = () => {
            isContentHovered = false;
            if (tiltRef.current) {
                tiltRef.current.updateSettings({max: maxTilt});
            }
        };

        content.addEventListener("mouseenter", handleContentMouseEnter);
        content.addEventListener("mouseleave", handleContentMouseLeave);

        // Update CSS variables from vanilla-tilt values
        const updateCssVariables = () => {
            if (!tiltRef.current) return;

            const {x, y} = tiltRef.current.getValues();
            // vanilla-tilt returns x (rotateY) and y (rotateX) in degrees
            // x: positive = tilt right, y: positive = tilt down
            const rotateX = -y; // CSS rotateX: positive = tilt up
            const rotateY = x; // CSS rotateY: positive = tilt right

            card.style.setProperty("--rotateX", rotateX.toFixed(2) + "deg");
            card.style.setProperty("--rotateY", rotateY.toFixed(2) + "deg");

            // Map tilt to -50..50 range for foil/glare positioning
            // Max tilt maps to ~50% offset
            const mx = (rotateY / maxTilt) * 50;
            const my = (rotateX / maxTilt) * 50;
            card.style.setProperty("--mx", mx.toFixed(1));
            card.style.setProperty("--my", my.toFixed(1));
            card.style.setProperty("--rx", rotateY.toFixed(1));

            // Sheen position (percentage)
            const px = 50 - (rotateY / maxTilt) * 50;
            card.style.setProperty("--px", px.toFixed(1) + "%");
        };

        // Listen for tilt changes
        card.addEventListener("tiltChange", updateCssVariables);

        // Also update on each frame for smooth floating
        let lastTime = performance.now();
        const floatUpdate = (currentTime) => {
            if (!isContentHovered && !isTouchDeviceRef.current && tiltRef.current) {
                // Floating animation when not hovering over content
                const time = currentTime / 1000;
                const floatX = Math.sin(time * floatSpeed * 0.7) * floatAmplitude;
                const floatY = Math.cos(time * floatSpeed * 1.1) * floatAmplitude * 0.7;

                // Apply floating by temporarily setting tilt values
                tiltRef.current.setValues([floatY, -floatX]); // vanilla-tilt expects [y, x]
            }
            updateCssVariables();
            floatRafRef.current = requestAnimationFrame(floatUpdate);
        };
        floatRafRef.current = requestAnimationFrame(floatUpdate);

        // Initial update
        updateCssVariables();

        return () => {
            content.removeEventListener("mouseenter", handleContentMouseEnter);
            content.removeEventListener("mouseleave", handleContentMouseLeave);
            card.removeEventListener("tiltChange", updateCssVariables);
            if (floatRafRef.current) {
                cancelAnimationFrame(floatRafRef.current);
            }
            if (tiltRef.current) {
                tiltRef.current.destroy();
                tiltRef.current = null;
            }
        };
    }, [maxTilt, maxTiltHover, speed, floatSpeed, floatAmplitude]);

    const sheenElement = sheen ? (
        <>
            <div className="glass-surface__foil" aria-hidden="true" />
            <div className="glass-surface__foil-lines" aria-hidden="true" />
            <div className="glass-surface__glare" aria-hidden="true" />
            <div
                className="glass-surface__sheen"
                style={{
                    "--sheen-color": sheenColor,
                    "--sheen-angle": `${sheenAngle}deg`,
                }}
                aria-hidden="true"
            />
        </>
    ) : null;

    return (
        <div ref={surfaceRef} style={{display: "contents"}}>
            <BaseGlassSurface
                width={resolvedWidth}
                height={resolvedHeight}
                borderRadius={borderRadius}
                distortionScale={distortionScale}
                displace={displace}
                backgroundOpacity={backgroundOpacity}
                backdrop={finalBackdrop}
                borderWidth={borderWidth}
                brightness={brightness}
                opacity={opacity}
                blur={blur}
                saturation={saturation}
                redOffset={redOffset}
                greenOffset={greenOffset}
                blueOffset={blueOffset}
                refraction={refraction}
                renderer={renderer}
                style={style}
                className={className}
                sheen={sheenElement}>
                {children}
            </BaseGlassSurface>
        </div>
    );
}
