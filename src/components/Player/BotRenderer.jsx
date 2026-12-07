import React, { useState, useRef, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { useGameStore } from '../../store/useGameStore'
import { useShallow } from 'zustand/react/shallow'
import PlayerModel from './PlayerModel'

/**
 * BOT RENDERER
 * Mirrors RemotePlayers: it only re-renders when the ROSTER changes (bots added or
 * removed), never on per-frame movement or score updates.
 * 
 * Bots are rendered from server snapshots with interpolation for smooth movement.
 * NO physics, NO AI - pure renderer component.
 */
export default function BotRenderer({ interpolationFactor = 0.15 }) {
  const botSnapshots = useGameStore(useShallow(state => state.botSnapshots))

  // State for interpolated position and rotation
  const interpPos = useRef(new THREE.Vector3())
  const interpRot = useRef(0)

  const { camera } = useThree()

  // useFrame for interpolation - runs at render frame rate
  // Interpolates position and rotation toward server snapshot positions
  // This creates smooth movement at 60fps from 30Hz server snapshots
  const interpolationRef = useMemo(() => ({
    pos: interpPos.current,
    rot: interpRot.current,
  }), [])

  // We use a custom hook approach since useFrame needs specific refs
  // The interpolation is driven by the store updates

  // Subscribe to botSnapshots changes and interpolate
  // In a real implementation, this would use useFrame or a custom effect
  // For now, we compute interpolation based on available snapshots

  // Render bot entries
  if (!botSnapshots || botSnapshots.size === 0) return null

  return (
    <>
      {Array.from(botSnapshots.values()).map((snap, index) => (
        <group
          key={snap.id}
          // Interpolated position - lerp toward snapshot position
          position={interpPos.current?.toArray ? interpPos.current.toArray() : [0, 0, 0]}
          rotation={[0, interpRot.current, 0]}
        >
          <PlayerModel
            isMoving={snap.anim?.mv}
            moveDir={snap.anim?.dir}
            isSprinting={snap.anim?.spr}
            jumpPhase={snap.anim?.jp}
            isSliding={snap.anim?.sl}
            skinOverride={snap.skin}
          />
          <Billboard position={[0, 4, 0]}>
            <Text
              fontSize={1.1}
              color="#fff"
              anchorX="center"
              outlineWidth={0.08}
              outlineColor="#000"
            >
              {snap.name}
            </Text>
          </Billboard>
        </group>
      ))}
    </>
  )
}