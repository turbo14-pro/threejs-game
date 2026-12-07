import React, { memo, useEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useGameStore } from '../../store/useGameStore'
import BotRenderer from './BotRenderer'
import { debugLog } from '../../utils/debugLog.js'

/**
 * BOT PLAYERS MANAGER
 * Mirrors RemotePlayers: it only re-renders when the ROSTER changes (bots added or
 * removed), never on per-frame movement or score updates.
 */
export default function BotPlayers() {
  const botSnapshots = useGameStore(useShallow(state => state.botSnapshots ?? {}))

  // --- TEMP BOT LOCATION DIAGNOSTIC ---
  useEffect(() => {
    debugLog("bot", "[BOTPLAYERS PATH] botSnapshots entries=%d (server bots render via RemotePlayers)", Object.keys(botSnapshots ?? {}).length)
  }, [botSnapshots])
  // --- END TEMP BOT LOCATION DIAGNOSTIC ---

  return (
    <>
      {Array.from(Object.values(botSnapshots ?? {})).map((snap, index) => (
        <BotRenderer key={snap?.id} interpolationFactor={0.15} />
      ))}
    </>
  )
}
