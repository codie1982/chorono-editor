'use client'

import { useId } from 'react'
import { GAME_POINT_LIGHT_BLEND, sampleGamePointLights } from '@/lib/game/render/gamePointLights'
import type { GameActorFrame } from '@/lib/game/runtime'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import styles from './gameLight2DLayer.module.css'

/** Layer world lighting above the Scene or Preview artwork and below their
 * screen overlays. Each source blends independently in the viewport's isolated
 * design surface. The SVG transforms the entire world-space radial field. */
export function GameLight2DLayer({ actors, previousActors, alpha, worldToDesign, design }: {
  actors: readonly GameActorFrame[]
  previousActors?: readonly GameActorFrame[]
  alpha: number
  worldToDesign: Matrix2D
  design: { width: number; height: number }
}) {
  const id = useId()
  const lights = sampleGamePointLights(actors, previousActors, alpha)
  if (!lights.length) return null
  const { a, b, c, d, e, f } = worldToDesign
  const transform = `matrix(${a} ${b} ${c} ${d} ${e} ${f})`
  return <>{lights.map(({ id: actorId, x, y, radius, color, intensity }, index) => {
    const gradient = `${id}-${index}`
    return <svg key={actorId} className={styles.light} width={design.width} height={design.height}
      aria-hidden="true" data-game-light2d={actorId} style={{ mixBlendMode: GAME_POINT_LIGHT_BLEND }}>
      <defs><radialGradient id={gradient} gradientUnits="userSpaceOnUse" cx={x} cy={y} r={radius}>
        <stop offset="0" stopColor={color} stopOpacity={intensity} />
        <stop offset="1" stopColor={color} stopOpacity={0} />
      </radialGradient></defs>
      <circle cx={x} cy={y} r={radius} fill={`url(#${gradient})`} transform={transform} />
    </svg>
  })}</>
}
