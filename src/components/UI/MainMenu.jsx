import React, {useState, useEffect} from "react";
import {useGameStore} from "../../store/useGameStore";
import {useMenuKeyboard} from "../../hooks/useMenuKeyboard.js";
import Options from "./Options.jsx";
import GlassSurface from "./GlassSurface";
import {Play, Settings, User, AlertCircle, CheckCircle} from "lucide-react";
import {requestGamePointerLock} from "../../utils/gameCanvas.js";
import {validateUsername} from "../../utils/profanityFilter.js";
import "./Menu.css";

export default function MainMenu() {
    const setGameState = useGameStore((state) => state.setGameState);
    const setUsername = useGameStore((state) => state.setUsername);
    const storedUsername = useGameStore((state) => state.player.username);

    const [page, setPage] = useState("START"); // 'START' | 'OPTIONS'
    const [isLoading, setIsLoading] = useState(false);
    const [username, setUsernameState] = useState("");
    const [usernameError, setUsernameError] = useState(null);
    const [usernameValid, setUsernameValid] = useState(false);

    // Prefill username from persisted store on mount
    useEffect(() => {
        if (storedUsername && storedUsername !== "Guest Player") {
            setUsernameState(storedUsername);
            const result = validateUsername(storedUsername);
            setUsernameError(result.error);
            setUsernameValid(result.valid);
        }
    }, [storedUsername]);

    useMenuKeyboard({
        enabled: true,
        screen: page,
        onBack: page === "OPTIONS" ? () => setPage("START") : undefined,
    });

    const handleUsernameChange = (e) => {
        const value = e.target.value;
        setUsernameState(value);

        // Validate on change
        const result = validateUsername(value);
        setUsernameError(result.error);
        setUsernameValid(result.valid);
    };

    const handleStartGame = async () => {
        // Validate username before starting
        const result = validateUsername(username);
        if (!result.valid) {
            setUsernameError(result.error);
            setUsernameValid(false);
            return;
        }

        // Save username to store
        setUsername(result.filtered);

        setIsLoading(true);
        setGameState("PLAYING");

        // Capture the mouse to enter the game instantly
        setTimeout(() => {
            requestGamePointerLock();
            setIsLoading(false);
        }, 100);
    };

    return (
        <div className="menu">
            <GlassSurface borderRadius={38} distortionScale={-180} displace={0.5} backgroundOpacity={0.1}>
                {page === "START" && (
                    <>
                        <h1 className="menu__title">FOOD FRENZY</h1>
                        <div className="menu__stack">
                            <div className="menu__username-field">
                                <label htmlFor="username" className="menu__username-label">
                                    <User size={18} strokeWidth={2} />
                                    <span>USERNAME</span>
                                </label>
                                <div className="menu__username-input-wrapper">
                                    <input
                                        id="username"
                                        type="text"
                                        className={`menu__username-input ${
                                            usernameError ? "menu__username-input--error" : ""
                                        } ${usernameValid && username.length > 0 ? "menu__username-input--valid" : ""}`}
                                        value={username}
                                        onChange={handleUsernameChange}
                                        placeholder="Enter your username..."
                                        maxLength={20}
                                        autoComplete="username"
                                        autoFocus
                                        disabled={isLoading}
                                    />
                                    {username.length > 0 && (
                                        <span className="menu__username-status">
                                            {usernameError ? (
                                                <AlertCircle
                                                    size={16}
                                                    strokeWidth={2}
                                                    className="menu__username-status--error"
                                                />
                                            ) : usernameValid ? (
                                                <CheckCircle
                                                    size={16}
                                                    strokeWidth={2}
                                                    className="menu__username-status--valid"
                                                />
                                            ) : null}
                                        </span>
                                    )}
                                </div>
                                {usernameError && <span className="menu__username-error">{usernameError}</span>}
                            </div>
                            <button
                                className="menu__button"
                                onClick={handleStartGame}
                                disabled={isLoading || !usernameValid}>
                                <Play size={20} strokeWidth={2} />
                                <span className="menu__button-name">{isLoading ? "LOADING..." : "START GAME"}</span>
                            </button>
                            <button className="menu__button" onClick={() => setPage("OPTIONS")}>
                                <Settings size={20} strokeWidth={2} />
                                <span className="menu__button-name">OPTIONS</span>
                            </button>
                        </div>
                    </>
                )}

                {page === "OPTIONS" && <Options onBack={() => setPage("START")} />}
            </GlassSurface>
        </div>
    );
}
