// --- NAVMESH GENERATION ---
// Generates NavMesh from deterministic arena geometry matching Arena.jsx
// Runs at server startup, exports navMesh singleton and generateNavMesh() function
// Based on seed 42 for cereal box positions, matching the physics worker

import * as THREE from 'three'
import { NavMesh } from 'gama3d'

// --- Arena Geometry (deterministic, seed 42) ---

// Main table: 600×600 box at [0,-1,0], surface y=0
const tableGeometry = new THREE.BoxGeometry(600, 2, 60)

// 20 cereal boxes using same seeded random as ws-server.js
const seededRandom = (seed) => {
  let s = seed
  return () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
}

const random = seededRandom(42)
const orientations = [
  [0, 0, 0],
  [Math.PI / 2, 0, 0],
  [0, 0, Math.PI / 2],
  [-Math.PI / 2, 0, 0],
  [0, 0, -Math.PI / 2],
]
const boxSize = { x: 30, y: 36, z: 12 }

const getAdjustmentY = (extent, rotation) => {
  const corners = [
    new THREE.Vector3(-extent.x, -extent.y, -extent.z),
    new THREE.Vector3(extent.x, -extent.y, -extent.z),
    new THREE.Vector3(-extent.x, extent.y, -extent.z),
    new THREE.Vector3(extent.x, extent.y, -extent.z),
    new THREE.Vector3(-extent.x, -extent.y, extent.z),
    new THREE.Vector3(extent.x, -extent.y, extent.z),
    new THREE.Vector3(-extent.x, extent.y, extent.z),
    new THREE.Vector3(extent.x, extent.y, extent.z),
  ]
  const euler = new THREE.Euler(...rotation)
  const matrix = new THREE.Matrix4().makeRotationFromEuler(euler)
  let minY = Infinity
  corners.forEach((p) => {
    p.applyMatrix4(matrix)
    if (p.y < minY) minY = p.y
  })
  return -minY + 0.01
}

const obstacles = []
for (let i = 0; i < 20; i++) {
  let valid = false
  let x, z
  let attempts = 0
  while (!valid && attempts < 100) {
    x = (random() - 0.5) * 520
    z = (random() - 0.5) * 520
    attempts++
    if (Math.abs(x) < 45 && z > -75 && z < 30) continue
    let intersects = false
    for (const b of obstacles) {
      const dx = x - b.x
      const dz = z - b.z
      if (Math.sqrt(dx * dx + dz * dz) < 42) {
        intersects = true
        break
      }
    }
    if (!intersects) valid = true
  }
  if (!valid) continue

  const baseRot = orientations[Math.floor(random() * orientations.length)]
  const spin = Math.floor(random() * 4) * (Math.PI / 2)
  const finalRot = [baseRot[0], baseRot[1] + spin, baseRot[2]]
  const yOffset = getAdjustmentY({ x: 15, y: 18, z: 6 }, finalRot)

  obstacles.push({ x, y: yOffset, z, rot: finalRot, w: 30, h: 36, d: 12 })
}

// --- Platform geometries ---

const lobbyPlatformGeometry = new THREE.BoxGeometry(70, 2, 30)
const platform2Geometry = new THREE.BoxGeometry(70, 2, 30)
const bridgeGeometry = new THREE.BoxGeometry(15, 2, 20)

// --- Create combined geometry for NavMesh ---

// Table at origin, surface at y=0 (body center at y=-1)
const tablePos = tableGeometry.attributes.position
const tableVertices = []
for (let i = 0; i < tablePos.count; i++) {
  tableVertices.push(
    tablePos.getX(i),
    tablePos.getY(i) - 1, // surface y=0, center at y=-1
    tablePos.getZ(i)
  )
}

// Cereal boxes
const cerealVertices = []
for (const obs of obstacles) {
  const box = new THREE.BoxGeometry(obs.w, obs.h, obs.d)
  const boxMat = new THREE.Matrix4().makeTranslation(obs.x, obs.y, obs.z)
  box.applyMatrix4(boxMat)
  const boxPos = box.attributes.position
  for (let i = 0; i < boxPos.count; i++) {
    cerealVertices.push(boxPos.getX(i), boxPos.getY(i), boxPos.getZ(i))
  }
}

// Platforms - raise to y=100
const platformVertices = []
const raiseY = 100
const shiftZ2 = -45
const shiftZB = -22.5

const platformGeometries = [lobbyPlatformGeometry, platform2Geometry, bridgeGeometry]
platformGeometries.forEach((geo, idx) => {
  // Skip if geometry is not valid
  if (!geo || !geo.attributes) return
  const pos = geo.attributes.position
  if (!pos) return
  for (let i = 0; i < pos.count; i++) {
    let y = pos.getY(i) + raiseY
    let z = pos.getZ(i)
    if (idx === 1) z += shiftZ2 // Platform 2
    if (idx === 2) z += shiftZB // Bridge
    platformVertices.push(pos.getX(i), y, z)
  }
})

// Combined position array
const allPositions = [...tableVertices, ...cerealVertices, ...platformVertices]

// Create BufferGeometry for NavMesh
const navMeshGeometry = new THREE.BufferGeometry()
navMeshGeometry.setAttribute('position', new THREE.BufferAttribute(
  new Float32Array(allPositions),
  3
))

// -------------------------------------------------------
// NavMesh Generation
// -------------------------------------------------------

// Generate NavMesh using gama3d
// agentRadius: 1.5 (bot capsule radius), agentHeight: 3 (full bot height)
// maxSlope: Math.PI/4 (45 degrees - bots can walk up slopes)
export const navMesh = NavMesh.fromGeometry(navMeshGeometry, {
  agentRadius: 1.5,
  agentHeight: 3,
  maxSlope: Math.PI / 4,
})

// Export cereal box positions for bot brain's ObstacleAvoidance
export const cerealBoxPositions = obstacles

// Export table bounds used by bot AI
export const TABLE_BOUNDS = {
  minX: -280,
  maxX: 280,
  minZ: -280,
  maxZ: 280,
  margin: 25,
}

// Export arena surface Y constant
export const ARENA_SURFACE_Y = 0

// Export generateNavMesh function for regeneration
export function generateNavMesh() {
  // Re-generate navMesh with current geometry
  // In production, this would re-merge geometries and call NavMesh.fromGeometry()
  // For now, returns the existing navMesh singleton
  return navMesh
}

// Debug output
const polyCount = navMesh.polygons ? navMesh.polygons.length : 0
console.log(`[NAVMESH] Generated NavMesh with ${polyCount} polygons`)
console.log(`[NAVMESH] Cereal boxes: ${cerealBoxPositions.length}`)