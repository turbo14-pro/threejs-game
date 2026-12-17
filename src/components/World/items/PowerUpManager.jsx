import {useEffect, useState} from "react";
import {PowerUpCoin, waitForIcons} from "./PowerUpCoin.jsx";
import {useGameStore} from "../../../store/useGameStore";
import {useShallow} from "zustand/react/shallow";
import {encode} from "msgpackr";
import {debugLog} from "../../../utils/debugLog.js";

// ---------------------------------------------------------------------------
// PowerUpManager — renders the server-authoritative power-up coins.
// The server owns spawning and removal; this component only draws the coins
// and asks the server to collect one when the local player reaches it.
// ---------------------------------------------------------------------------

export function PowerUpManager() {
    const [iconsReady, setIconsReady] = useState(false);
    const powerUps = useGameStore(useShallow((state) => state.powerUps));

    // Wait for high-res icon textures to render
    useEffect(() => {
        waitForIcons().then(() => setIconsReady(true));
    }, []);

    if (!iconsReady) return null;

    return (
        <group>
            {powerUps.map((coin) => (
                <PowerUpCoin
                    key={coin.id}
                    spawnPosition={coin.position}
                    category={coin.category}
                    rarity={coin.rarity}
                    onCollected={(playerPos) => {
                        // Read wsRef at CALL TIME (not render time) to avoid stale closure.
                        // The server derives the collector from the socket, so
                        // we only send the id. It validates reach and removes
                        // the coin for everyone via `powerUpCollected`.
                        const ws = useGameStore.getState().wsRef;
                        if (ws && ws.readyState === WebSocket.OPEN) {
                            const payload = {
                                type: "collectPowerUp",
                                powerUpId: coin.id,
                                playerPos: playerPos, // Include client's position for server validation
                            };
                            debugLog("powerup", `[CLIENT] Sending collectPowerUp:`, payload);
                            ws.send(encode(payload, {binary: true}));
                        } else {
                            debugLog(
                                "powerup",
                                `[CLIENT] Cannot send collectPowerUp: ws=${!!ws}, readyState=${ws?.readyState}`
                            );
                        }
                    }}
                />
            ))}
        </group>
    );
}
