import React, {useState, useEffect, useMemo} from "react";
import {useGameStore} from "../../store/useGameStore";
import {useShallow} from "zustand/react/shallow";
import {useMenuKeyboard} from "../../hooks/useMenuKeyboard.js";
import Options from "./Options.jsx";
import {GlassPanel} from "./GlassPanel";
import {Play, Settings, RotateCcw, LogOut} from "lucide-react";
import {requestGamePointerLock} from "../../utils/gameCanvas.js";
import "./Menu.css";

export default function PauseMenu() {
    const setGameState = useGameStore((state) => state.setGameState);
    const gameState = useGameStore((state) => state.game.state);
    const setMobileInput = useGameStore((state) => state.setMobileInput);
    const mobileInput = useGameStore(useShallow((state) => state.mobileInput));
    const powerUp = useGameStore((state) => state.powerUp);
    const rippleDebug = useGameStore(useShallow((state) => state.debugRipple));
    const settings = useGameStore(useShallow((state) => state.settings));
    const username = useGameStore((state) => state.player.username);

    const isPaused = gameState === "PAUSED";
    const [showOptions, setShowOptions] = useState(false);
    const [showControls, setShowControls] = useState(false);
    const [isTouchDevice, setIsTouchDevice] = useState(false);
    const [isResuming, setIsResuming] = useState(false);
    const [isQuittingToMenu, setIsQuittingToMenu] = useState(false);
    const menuScreen = showOptions ? "OPTIONS" : showControls ? "CONTROLS" : "PAUSED";

    const menuRef = useMenuKeyboard({
        enabled: isPaused,
        screen: menuScreen,
        onBack:
            isPaused && menuScreen !== "PAUSED"
                ? () => {
                      if (showOptions) setShowOptions(false);
                      else if (showControls) setShowControls(false);
                  }
                : undefined,
    });

    useEffect(() => {
        // Detect touch device
        setIsTouchDevice("ontouchstart" in window || navigator.maxTouchPoints > 0);

        const handlePointerLockChange = () => {
            const locked = !!document.pointerLockElement;
            if (locked) {
                // Pointer locked - resume the game
                setGameState("PLAYING");
                setShowOptions(false);
                setShowControls(false); // Reset controls on lock
            } else if (!isQuittingToMenu) {
                // Pointer unlocked (e.g., user pressed ESC) - pause the game
                setGameState("PAUSED");
            }
        };

        document.addEventListener("pointerlockchange", handlePointerLockChange);

        return () => {
            document.removeEventListener("pointerlockchange", handlePointerLockChange);
        };
    }, []);

    // Reset quit flag when leaving the paused state so future ESC pauses work normally
    useEffect(() => {
        if (gameState !== "PAUSED") {
            setIsQuittingToMenu(false);
        }
    }, [gameState]);

    const handleResume = async () => {
        if (isTouchDevice) {
            setIsResuming(false);
        } else {
            // Request pointer lock - the pointerlockchange event will also set game state to PLAYING
            requestGamePointerLock();
            setIsResuming(false);
        }
    };

    const handleQuit = () => {
        setIsQuittingToMenu(true);
        if (document.pointerLockElement) document.exitPointerLock();
        setGameState("MENU");
    };

    const handleRespawn = () => {
        // Restart: atomically set the lobby spawn target, increment teleportCount,
        // heal, and return to PLAYING. The PlayerController applies the teleport
        // and resets movement/animation state. restartPlayer is atomic so the
        // teleport subscriber never observes a stale or missing target.
        useGameStore.getState().restartPlayer();
    };

    if (!isPaused) return null;

    return (
        <GlassPanel isOpen={true} width={4} height={3.5} distance={5} tiltIntensity={12} menuRef={menuRef}>
            {showOptions ? (
                <Options onBack={() => setShowOptions(false)} />
            ) : showControls ? (
                <>
                    <h1 className="menu__title">CONTROLS</h1>
                    <div className="controls-grid menu__controls">
                        {!isTouchDevice ? (
                            <>
                                <div className="control-row">
                                    <span className="key">WASD</span> MOVE
                                </div>
                                <div className="control-row">
                                    <span className="key">SHIFT</span> WALK
                                </div>
                                <div className="control-row">
                                    <span className="key">C</span> SLIDE
                                </div>
                                <div className="control-row">
                                    <span className="key">SPACE</span> JUMP
                                </div>
                                <div className="control-row">
                                    <span className="key">MOUSE</span> LOOK
                                </div>
                                <div className="control-row">
                                    <span className="key">ESC</span> PAUSE
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="control-row">
                                    <span className="touch-dot"></span> JOYSTICK TO MOVE
                                </div>
                                <div className="control-row">
                                    <span className="touch-dot"></span> DRAG RIGHT TO LOOK
                                </div>
                                <div className="control-row">
                                    <span className="btn-small">TAP BUTTONS</span> ACTION
                                </div>
                            </>
                        )}
                    </div>
                    <button className="menu__button" onClick={() => setShowControls(false)}>
                        <span className="menu__button-name">BACK</span>
                    </button>
                </>
            ) : (
                <>
                    <h1 className="menu__title">PAUSED</h1>
                    <div className="menu__stack">
                        <button className="menu__button" onClick={handleResume} disabled={isResuming}>
                            <Play size={18} strokeWidth={2} />
                            <span className="menu__button-name">{isResuming ? "RESUMING..." : "RESUME"}</span>
                        </button>
                        <button className="menu__button" onClick={() => setShowOptions(true)}>
                            <Settings size={18} strokeWidth={2} />
                            <span className="menu__button-name">OPTIONS</span>
                        </button>
                        <button className="menu__button" onClick={handleRespawn}>
                            <RotateCcw size={18} strokeWidth={2} />
                            <span className="menu__button-name">RESTART</span>
                        </button>
                        <button className="menu__button menu__button--danger" onClick={handleQuit}>
                            <LogOut size={18} strokeWidth={2} />
                            <span className="menu__button-name">MAIN MENU</span>
                        </button>
                    </div>
                </>
            )}
        </GlassPanel>
    );
}
