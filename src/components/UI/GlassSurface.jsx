import React, {useEffect, useRef, useMemo, useCallback} from "react";
import "./GlassSurface.css";
import {GlassSurface as BaseGlassSurface} from "@imsvidskiy/glass-surface-react";

/**
 * GlassSurface component - wraps the local @imsvidskiy/glass-surface-react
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
 * - maxTiltAngleX?: number (optional, default 35) - max tilt for X axis when NOT hovering
 * - maxTiltAngleY?: number (optional, default 35) - max tilt for Y axis when NOT hovering
 * - maxTiltAngleHoverX?: number (optional, default 8) - max tilt for X axis when hovering
 * - maxTiltAngleHoverY?: number (optional, default 8) - max tilt for Y axis when hovering
 * - lerpFactor?: number (optional, default 0.05) - smoothing factor for tilt animation
 * - lerpFactorHover?: number (optional, default 0.08) - smoothing factor when hovering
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
    maxTiltAngleX = 35,
    maxTiltAngleY = 35,
    maxTiltAngleHoverX = 3,
    maxTiltAngleHoverY = 3,
    lerpFactor = 0.05,
    lerpFactorHover = 0.08,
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

    const lerp = useCallback((start, end, amount) => {
        return (1 - amount) * start + amount * end;
    }, []);

    const remap = useCallback((value, oldMax, newMax) => {
        const newValue = ((value + oldMax) * (newMax * 2)) / (oldMax * 2) - newMax;
        return Math.min(Math.max(newValue, -newMax), newMax);
    }, []);

    useEffect(() => {
        // Respect prefers-reduced-motion
        const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (prefersReduced) return;

        const card = surfaceRef.current?.querySelector(".glass-surface");
        if (!card) return;

        // Detect touch device
        const isTouchDevice = "ontouchstart" in window || navigator.maxTouchPoints > 0;

        // State for tracking hover and mouse position
        let isHovering = false;
        let mouseInWindow = false;
        let mouseX = 0;
        let mouseY = 0;
        let lastTime = performance.now();

        // Resolve max tilt angles with per-axis overrides
        const getMaxTiltX = (hovering) => (hovering ? maxTiltAngleHoverX : maxTiltAngleX);
        const getMaxTiltY = (hovering) => (hovering ? maxTiltAngleHoverY : maxTiltAngleY);

        // Resolve lerp factor
        const getLerpFactor = (hovering) => (hovering ? lerpFactorHover : lerpFactor);

        const handleMouseEnter = () => {
            isHovering = true;
        };

        const handleMouseMove = (event) => {
            const rect = card.getBoundingClientRect();
            const centerX = (rect.left + rect.right) / 2;
            const centerY = (rect.top + rect.bottom) / 2;
            mouseX = event.clientX - centerX;
            mouseY = event.clientY - centerY;
            mouseInWindow = true;

            // Normalize against the card's bounding rect for more natural parallax
            // Use hover max angles when hovering, non-hover max angles when in window but not hovering
            const maxX = getMaxTiltX(isHovering);
            const maxY = getMaxTiltY(isHovering);
            const x = remap(mouseX, rect.width / 2, maxX);
            const y = remap(mouseY, rect.height / 2, maxY);
            card.dataset.rotateX = x;
            card.dataset.rotateY = -y;
        };

        const handleMouseLeave = () => {
            isHovering = false;
        };

        const handleWindowMouseLeave = () => {
            mouseInWindow = false;
            isHovering = false;
        };

        // Add event listeners for hover detection
        // Listen on window for mousemove to track mouse anywhere in the viewport
        window.addEventListener("mousemove", handleMouseMove);
        card.addEventListener("mouseenter", handleMouseEnter);
        card.addEventListener("mouseleave", handleMouseLeave);
        // Also listen on window for mouseleave when cursor leaves the window entirely
        window.addEventListener("mouseleave", handleWindowMouseLeave);

        let rafId;
        const update = (currentTime) => {
            lastTime = currentTime;

            let currentX = parseFloat(card.style.getPropertyValue("--rotateY"));
            let currentY = parseFloat(card.style.getPropertyValue("--rotateX"));
            if (isNaN(currentX)) currentX = 0;
            if (isNaN(currentY)) currentY = 0;

            let targetX, targetY;
            const currentLerpFactor = getLerpFactor(isHovering);

            if (mouseInWindow && !isTouchDevice) {
                // Mouse is in window (hovering or not) - use mouse position with appropriate max angles
                targetX = parseFloat(card.dataset.rotateX) || 0;
                targetY = parseFloat(card.dataset.rotateY) || 0;
            } else {
                // Mouse outside window or touch device - floating animation
                const maxX = getMaxTiltX(false);
                const maxY = getMaxTiltY(false);

                // Slow floating animation using sine waves with different frequencies for X and Y
                const time = currentTime / 1000; // Convert to seconds
                const floatX = Math.sin(time * floatSpeed * 0.7) * floatAmplitude;
                const floatY = Math.cos(time * floatSpeed * 1.1) * floatAmplitude * 0.7;

                // Clamp floating to non-hover max angles
                targetX = Math.max(-maxX, Math.min(maxX, floatX));
                targetY = Math.max(-maxY, Math.min(maxY, floatY));
            }

            const x = lerp(currentX, targetX, currentLerpFactor);
            const y = lerp(currentY, targetY, currentLerpFactor);
            card.style.setProperty("--rotateY", x + "deg");
            card.style.setProperty("--rotateX", y + "deg");
            card.style.setProperty("--posY", x * 10 + "px");
            card.style.setProperty("--posX", y * 10 + "px");

            rafId = requestAnimationFrame(update);
        };
        rafId = requestAnimationFrame(update);

        return () => {
            window.removeEventListener("mousemove", handleMouseMove);
            card.removeEventListener("mouseenter", handleMouseEnter);
            card.removeEventListener("mouseleave", handleMouseLeave);
            window.removeEventListener("mouseleave", handleWindowMouseLeave);
            cancelAnimationFrame(rafId);
        };
    }, [
        maxTiltAngleX,
        maxTiltAngleY,
        maxTiltAngleHoverX,
        maxTiltAngleHoverY,
        lerpFactor,
        lerpFactorHover,
        floatSpeed,
        floatAmplitude,
        remap,
        lerp,
    ]);

    const sheenElement = sheen ? (
        <div
            className="glass-surface__sheen"
            style={{
                "--sheen-color": sheenColor,
                "--sheen-angle": `${sheenAngle}deg`,
            }}
            aria-hidden="true"
        />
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
