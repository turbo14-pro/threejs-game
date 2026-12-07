import {useEffect, useState} from "react";
import {PowerUpCoin, waitForIcons} from "./PowerUpCoin.jsx";
import {useGameStore} from "../../../store/useGameStore";
import {encode} from "msgpackr";

// ---------------------------------------------------------------------------
// PowerUpManager — renders the server-authoritative power-up coins.
// The server owns spawning and removal; this component only draws the coins
// and asks the server to collect one when the local player reaches it.
// ---------------------------------------------------------------------------

export function PowerUpManager() {
    const [iconsReady, setIconsReady] = useState(false);
    const powerUps = useGameStore((state) => state.powerUps);
    // The store holds the live WebSocket instance (not a ref object).
    const ws = useGameStore((state) => state.wsRef);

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
                    onCollected={() => {
                        // The server derives the collector from the socket, so
                        // we only send the id. It validates reach and removes
                        // the coin for everyone via `powerUpCollected`.
                        if (ws && ws.readyState === WebSocket.OPEN) {
                            ws.send(
                                encode(
                                    {
                                        type: "collectPowerUp",
                                        powerUpId: coin.id,
                                    },
                                    {binary: true}
                                )
                            );
                        }
                    }}
                />
            ))}
        </group>
    );
}
