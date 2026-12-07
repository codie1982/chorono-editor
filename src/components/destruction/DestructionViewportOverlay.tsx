'use client'

import { useMemo } from 'react'
import type { OverrideMap } from '@/lib/evaluator'
import type { FractureGeometryPreview } from '@/lib/fracture/FractureGeometryAuthoring'
import { fractureFragmentColor } from '@/lib/fracture/AppliedFractureOverlay'
import { L, M, pathToSvgString } from '@/lib/geometry/PathCommand'
import { createLayerWorldMatrixResolver } from '@/lib/geometry/resolveLayerWorldMatrix'
import type { ChronoScene } from '@/lib/types'
import { fractureRingsPath } from './fractureRingsPath'

/** Project source-local preview rings through the same hierarchy and pose as
 * Canvas. Even-odd paths keep each hole empty. This SVG is editor-only and
 * owns no scene, history, solver, picking or render-resource state. */
export function DestructionViewportOverlay({ scene, timeMs, overrides, preview }: {
  scene: ChronoScene; timeMs: number; overrides?: OverrideMap; preview: FractureGeometryPreview
}) {
  const paths = useMemo(() => {
    const source = scene.layers.find(layer => layer.id === preview.settings.sourceLayerId)
    if (!source || source.hidden) return []
    const matrix = createLayerWorldMatrixResolver(scene, timeMs, overrides)(source)
    return preview.generation.fragments.map((fragment, index) => ({
      id: fragment.id,
      path: fractureRingsPath(fragment.boundaryRings.map(ring => ring.points.map(point => matrix.applyToPoint(point)))),
      color: fractureFragmentColor(preview.generation.generationId, fragment.id, undefined, index),
    }))
  }, [scene, timeMs, overrides, preview])
  const cracks = useMemo(() => (preview.maskCrackPreview ?? []).filter(points => points.length > 1)
    .map(points => pathToSvgString({ closed: false, commands: points.map(({ x, y }, i) => i ? L(x, y) : M(x, y)) })),
  [preview.maskCrackPreview])
  if (!paths.length) return null
  const viewBox = `0 0 ${scene.composition.width} ${scene.composition.height}`
  return <>
    <svg aria-hidden="true" data-destruction-preview={preview.settings.sourceLayerId} viewBox={viewBox}
      className="pointer-events-none absolute inset-0 z-[21] h-full w-full overflow-visible">
      {paths.map(({ id, path, color }) => <path key={id} data-destruction-fragment={id} d={path}
        fill={color} fillRule="evenodd" fillOpacity={0.24} stroke={color}
        strokeOpacity={0.94} strokeWidth={1.35} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
    </svg>
    {cracks.length > 0 && <svg aria-hidden="true" data-destruction-mask-cracks="" viewBox={viewBox}
      className="pointer-events-none absolute inset-0 z-[22] h-full w-full overflow-visible">
      {cracks.map((path, index) => <path key={index} data-destruction-mask-crack="" d={path} fill="none"
        stroke="#fbbf24" strokeWidth={2} strokeDasharray="5 3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
    </svg>}
  </>
}
