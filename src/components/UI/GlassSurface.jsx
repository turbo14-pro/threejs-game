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
 * - maxTiltAngle?: number (optional, default 20) - maximum tilt in degrees
 * - lerpFactor?: number (optional, default 0.05) - smoothing factor for tilt animation
 * - dynamicDisplaceSrc?: string (optional) - URL for dynamic displacement backdrop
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
    maxTiltAngle = 20,
    maxTiltAngleX = 5, // New: separate X axis tilt limit (forward/backward)
    maxTiltAngleY = 2, // New: separate Y axis tilt limit (side/side)
    lerpFactor = 0.05,
    // Floating/rocking motion config when not hovering
    floatAmplitudeX = 10, // Degrees of side-to-side oscillation
    floatAmplitudeY = 3, // Degrees of forward-backward oscillation
    floatSpeed = 0.05, // Speed of oscillation in cycles per second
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

        const handleMouseMove = (event) => {
            const rect = card.getBoundingClientRect();
            const centerX = (rect.left + rect.right) / 2;
            const centerY = (rect.top + rect.bottom) / 2;
            const posX = event.clientX - centerX;
            const posY = event.clientY - centerY;
            // Normalize against the window (not the card) so the tilt tracks the mouse
            // anywhere inside .menu, which fills the whole window.
            // Check if mouse is within the card boundaries (covers canvas and all children)
            const isOverCard =
                rect.top <= event.clientY &&
                event.clientY <= rect.bottom &&
                rect.left <= event.clientX &&
                event.clientX <= rect.right;
            // Use separate tilt limits only when hovering over the card, otherwise fall back to maxTiltAngle
            const tiltX = isOverCard ? maxTiltAngleX ?? maxTiltAngle : maxTiltAngle;
            const tiltY = isOverCard ? maxTiltAngleY ?? maxTiltAngle : maxTiltAngle;
            const x = remap(posX, window.innerWidth / 2, tiltX);
            const y = remap(posY, window.innerHeight / 2, tiltY);
            card.dataset.rotateX = x;
            card.dataset.rotateY = -y;
            // Update the hover state for the animation loop
            currentIsOverCard = isOverCard;
        };

        const handleMouseLeave = () => {
            card.dataset.rotateX = 0;
            card.dataset.rotateY = 0;
        };

        window.addEventListener("mousemove", handleMouseMove);
        document.documentElement.addEventListener("mouseleave", handleMouseLeave);

        // Floating/rocking motion state when not hovering
        let t = 0;
        const floatX = maxTiltAngleX ?? maxTiltAngle;
        const floatY = maxTiltAngleY ?? maxTiltAngle;

        // Random seed for consistent organic variation per component instance
        const randomSeed = Math.floor(Math.random() * 1000);

        // Cache isOverCard state - will be updated on each mousemove
        let currentIsOverCard = false;

        let rafId;
        const update = () => {
            let currentX = parseFloat(card.style.getPropertyValue("--rotateY"));
            let currentY = parseFloat(card.style.getPropertyValue("--rotateX"));
            if (isNaN(currentX)) currentX = 0;
            if (isNaN(currentY)) currentY = 0;

            // Calculate floating/rocking target when not hovering
            // Gentle oscillation with organic randomness
            const floatRandomX = (Math.random() - 0.5) * 2; // -1 to 1 random variation
            const floatRandomY = (Math.random() - 0.5) * 1; // -0.5 to 0.5 random variation

            // Gentle oscillation around -12 (rotateY) and 2 (rotateX) with organic randomness
            const floatTargetX = -12 + floatAmplitudeX * Math.sin(t * floatSpeed * 2 * Math.PI) + floatRandomX;
            const floatTargetY = 2 + floatAmplitudeY * Math.sin(t * floatSpeed * 2 * Math.PI) + floatRandomY;

            const targetX = currentIsOverCard ? parseFloat(card.dataset.rotateX) || 0 : floatTargetX;
            const targetY = currentIsOverCard ? parseFloat(card.dataset.rotateY) || 0 : floatTargetY;

            const x = lerp(currentX, targetX, lerpFactor);
            const y = lerp(currentY, targetY, lerpFactor);
            card.style.setProperty("--rotateY", x + "deg");
            card.style.setProperty("--rotateX", y + "deg");
            t += 0.016; // approximate delta time
            rafId = requestAnimationFrame(update);
        };
        rafId = requestAnimationFrame(update);

        return () => {
            window.removeEventListener("mousemove", handleMouseMove);
            document.documentElement.removeEventListener("mouseleave", handleMouseLeave);
            cancelAnimationFrame(rafId);
        };
    }, [maxTiltAngle, lerpFactor, remap, lerp, floatAmplitudeX, floatAmplitudeY, floatSpeed]);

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
                className={className}>
                {children}
            </BaseGlassSurface>
        </div>
    );
}
