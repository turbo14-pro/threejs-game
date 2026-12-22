import React, {useRef} from "react";
import {Physics} from "@react-three/rapier";
import {useGameStore} from "../store/useGameStore";
import EnvironmentSetup from "./World/EnvironmentSetup.jsx";
import Arena from "./World/Arena.jsx";
import PlayerController from "./Player/PlayerController.jsx";
import RemotePlayers from "./Player/RemotePlayers.jsx";
import Effects from "./World/Effects.jsx";
import SoundListener from "./World/SoundListener.jsx";
import AmbientBed from "./World/AmbientBed.jsx";
import AmbientSFX from "./World/AmbientSFX.jsx";
import Occlusion from "./World/Occlusion.jsx";
import MusicPlayer from "./World/MusicPlayer.jsx";

export default function GameCanvas({sendUpdate}) {
    const gameState = useGameStore((state) => state.game.state);
    const physicsDebug = useGameStore((state) => state.settings.physicsDebug);
    // Shared ref so LightFollower can read the player's physics position directly.
    const rigidBodyRef = useRef();

    return (
        <>
            <EnvironmentSetup />
            <SoundListener />
            <AmbientBed />
            <AmbientSFX />
            <Occlusion />
            <MusicPlayer />
            <Physics gravity={[0, -90.81, 0]} timestep={0.0333} debug={physicsDebug}>
                <Arena />
                {/* Always render PlayerController when in PLAYING or PAUSED to maintain camera position */}
                {gameState === "PLAYING" || gameState === "PAUSED" ? (
                    <>
                        <PlayerController sendUpdate={sendUpdate} rigidBodyRef={rigidBodyRef} />
                        <RemotePlayers />
                    </>
                ) : (
                    <> </>
                )}
            </Physics>
            <Effects />
        </>
    );
}
