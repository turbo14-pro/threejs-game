import React, {useState, useEffect, useMemo} from "react";
import {useGameStore} from "../../store/useGameStore";
import {useShallow} from "zustand/react/shallow";
import Joystick from "./Joystick.jsx";
import CameraJoystick from "./CameraJoystick.jsx";
import LatencyGraph from "./LatencyGraph.jsx";
import {PowerUpHUD} from "./PowerUpHUD.jsx";
import {PowerUpNotification} from "./PowerUpNotification.jsx";
import {User} from "lucide-react";
import "./Menu.css";

export default function HUD() {
    const setGameState = useGameStore((state) => state.setGameState);
    const gameState = useGameStore((state) => state.game.state);
    const setMobileInput = useGameStore((state) => state.setMobileInput);
    const mobileInput = useGameStore(useShallow((state) => state.mobileInput));
    const powerUp = useGameStore((state) => state.powerUp);
    const rippleDebug = useGameStore(useShallow((state) => state.debugRipple));
    const settings = useGameStore(useShallow((state) => state.settings));
    const username = useGameStore((state) => state.player.username);

    const isPaused = gameState === "PAUSED";
    const [tutorialStep, setTutorialStep] = useState(0); // 0=movement, 1=double jump, 2=slide tackle, null=done
    const [isTouchDevice, setIsTouchDevice] = useState(false);

    useEffect(() => {
        // Detect touch device
        setIsTouchDevice("ontouchstart" in window || navigator.maxTouchPoints > 0);

        // Auto-advance tutorial steps every 8 seconds
        const timer = setInterval(() => {
            setTutorialStep((prev) => {
                if (prev === null || prev >= 2) return null;
                return prev + 1;
            });
        }, 8000);

        return () => {
            clearInterval(timer);
        };
    }, []);

    const rippleDebugLabel = useMemo(() => {
        const pos = rippleDebug?.worldPosition;
        if (!pos) return "Ripple debug: n/a";
        return `Ripple debug: ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)} | screen ${
            rippleDebug.screenPosition?.x?.toFixed(0) ?? "0"
        }, ${rippleDebug.screenPosition?.y?.toFixed(0) ?? "0"}`;
    }, [rippleDebug]);

    const rippleRingStyles = useMemo(() => {
        const x = rippleDebug?.screenPosition?.x ?? 0;
        const y = rippleDebug?.screenPosition?.y ?? 0;
        const left = `${Math.max(12, Math.min(window.innerWidth - 12, x))}px`;
        const top = `${Math.max(12, Math.min(window.innerHeight - 12, y))}px`;

        return Array.from({length: 3}, (_, index) => ({
            position: "absolute",
            left,
            top,
            transform: "translate(-50%, -50%)",
            width: 140 + index * 100,
            height: 140 + index * 100,
            borderRadius: "50%",
            border: `${index === 0 ? 10 : 8}px solid rgba(125, 231, 255, 0.22)`,
            background: "rgba(125, 231, 255, 0.015)",
            boxShadow: "0 0 24px rgba(125, 231, 255, 0.12)",
            backdropFilter: "blur(6px)",
            zIndex: "var(--z-layered)",
            pointerEvents: "none",
            animation: "ripple-debug-pulse 1.4s ease-out infinite",
            animationDelay: `${index * 0.35}s`,
            opacity: 0.25,
        }));
    }, [rippleDebug?.screenPosition]);

    return (
        <div className="game-hud-root">
            {/* Dynamic Tutorial Overlay (sequential, top of screen) */}
            {tutorialStep !== null && !isPaused && (
                <div className="tutorial-overlay">
                    <div className="tutorial-content">
                        {tutorialStep === 0 && (
                            <>
                                <h2>MOVEMENT</h2>
                                {!isTouchDevice ? (
                                    <div className="control-row">
                                        <span className="key">WASD</span> MOVE
                                    </div>
                                ) : (
                                    <div className="control-row">
                                        <span className="touch-dot"></span> JOYSTICK TO MOVE
                                    </div>
                                )}
                            </>
                        )}
                        {tutorialStep === 1 && (
                            <>
                                <h2>DOUBLE JUMP</h2>
                                {!isTouchDevice ? (
                                    <div className="control-row">
                                        <span className="key">SPACE x2</span> DOUBLE JUMP
                                    </div>
                                ) : (
                                    <div className="control-row">
                                        <span className="touch-dot"></span> TAP JUMP TWICE
                                    </div>
                                )}
                            </>
                        )}
                        {tutorialStep === 2 && (
                            <>
                                <h2>SLIDE TACKLE</h2>
                                {!isTouchDevice ? (
                                    <div className="control-row">
                                        <span className="key">C</span> SLIDE WHILE MOVING
                                    </div>
                                ) : (
                                    <div className="control-row">
                                        <span className="btn-small">TAP SLIDE</span> SLIDE TACKLE
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* Username Display (Top Left) */}
            {!isPaused && username && (
                <div className="hud-username">
                    <User size={16} strokeWidth={2} />
                    <span>{username}</span>
                </div>
            )}

            {/* Latency/FPS Display */}
            {!isPaused && settings.displayFps && <LatencyGraph />}

            {!isPaused && rippleDebug?.enabled && (
                <>
                    <div
                        style={{
                            position: "absolute",
                            left: 16,
                            top: 16,
                            zIndex: "var(--z-default)",
                            background: "rgba(0,0,0,0.55)",
                            color: "#fff",
                            padding: "8px 10px",
                            borderRadius: 6,
                            fontSize: 12,
                            fontFamily: "monospace",
                            pointerEvents: "none",
                            maxWidth: "min(92vw, 420px)",
                        }}>
                        <div>{rippleDebugLabel}</div>
                        <div style={{marginTop: 4, color: "#7de7ff"}}>Ripple debug overlay enabled</div>
                    </div>
                    {rippleRingStyles.map((style, index) => (
                        <div key={index} style={style} />
                    ))}
                </>
            )}

            {/* Crosshair */}
            {!isPaused && !isTouchDevice && (
                <div className="crosshair">
                    <div className="crosshair-center" />
                </div>
            )}

            {/* Hamburger Menu Button (Touch Devices) */}
            {isTouchDevice && !isPaused && (
                <button
                    className="hamburger-btn"
                    onTouchStart={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setGameState("PAUSED");
                    }}>
                    <span className="hamburger-line"></span>
                    <span className="hamburger-line"></span>
                    <span className="hamburger-line"></span>
                </button>
            )}

            {/* Mobile Input UI */}
            {isTouchDevice && !isPaused && (
                <>
                    <Joystick />
                    <div className="camera-controls-area">
                        <button
                            className="mobile-btn camera-btn jump-btn"
                            onTouchStart={(e) => {
                                e.stopPropagation();
                                setMobileInput({jump: true});
                            }}
                            onTouchEnd={(e) => {
                                e.stopPropagation();
                                setMobileInput({jump: false});
                            }}>
                            JUMP
                        </button>
                        <div className="camera-mid-row">
                            <button
                                className={`mobile-btn camera-btn walk-btn ${
                                    mobileInput.walk ? "walk-active" : "run-active"
                                }`}
                                onTouchStart={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    setMobileInput({walk: !mobileInput.walk});
                                }}>
                                {mobileInput.walk ? "WALK" : "RUN"}
                            </button>
                            <CameraJoystick />
                            <button
                                className="mobile-btn camera-btn slide-btn"
                                onTouchStart={(e) => {
                                    e.stopPropagation();
                                    setMobileInput({slide: true});
                                }}
                                onTouchEnd={(e) => {
                                    e.stopPropagation();
                                    setMobileInput({slide: false});
                                }}>
                                SLIDE
                            </button>
                            {powerUp?.category === "dash" && (
                                <button
                                    className="mobile-btn camera-btn dash-btn"
                                    onTouchStart={(e) => {
                                        e.stopPropagation();
                                        setMobileInput({dash: true});
                                    }}
                                    onTouchEnd={(e) => {
                                        e.stopPropagation();
                                        setMobileInput({dash: false});
                                    }}>
                                    DASH
                                </button>
                            )}
                        </div>
                    </div>
                </>
            )}

            {/* Power-Up HUD */}
            <PowerUpHUD />
            <PowerUpNotification />
        </div>
    );
}
