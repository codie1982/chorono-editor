'use client'

import { useMemo } from 'react'
import type { OverrideMap } from '@/lib/evaluator'
import type { FractureSplineGuideSnapshot } from '@/lib/fracture/FractureSplineGuide'
import { L, M, pathToSvgString } from '@/lib/geometry/PathCommand'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { transformPathDefinition } from '@/lib/geometry/transformPathDefinition'
import { splineToPathDefinition } from '@/lib/spline'
import { retainSplineContours } from '@/lib/spline/topology/records'
import type { ChronoScene } from '@/lib/types'
import type { FractureSplineGuide } from '@/lib/types/fracture'

/** Draw the authored open guide until Preview publishes the sampled path used
 * by the fracture job. Both use composition pixels. This overlay owns no hit
 * testing, source edits, view resources or renderer/export state. */
export function DestructionSplineGuideOverlay({ scene, guide, preview, timeMs, overrides, zoom }: {
  scene: ChronoScene
  guide: FractureSplineGuide
  preview?: FractureSplineGuideSnapshot
  timeMs: number
  overrides?: OverrideMap
  zoom: number
}) {
  const path = useMemo(() => {
    if (preview?.points.length) return { closed: false, commands: preview.points.map(({ x, y }, i) => i ? L(x, y) : M(x, y)) }
    const layer = scene.layers.find(candidate => candidate.id === guide.layerId)
    const contour = layer?.spline?.contours[guide.contourId]
    if (!layer?.spline || !contour || contour.closed || !contour.segmentIds.length) return null
    const single = retainSplineContours(layer.spline, { [contour.id]: contour })
    const matrix = resolveLayerWorldMatrix(layer, scene, timeMs, overrides)
    return transformPathDefinition(splineToPathDefinition(single), matrix)
  }, [guide.layerId, guide.contourId, preview, scene, timeMs, overrides])
  const ends = path?.commands.filter(command => command.type !== 'Z')
  if (!path || !ends?.length) return null
  const d = pathToSvgString(path)
  const density = guide.mode === 'density'
  const reverse = density && guide.reverse
  const start = reverse ? ends.at(-1)! : ends[0]
  const end = reverse ? ends[0] : ends.at(-1)!
  const color = density ? '#38bdf8' : '#fb923c'
  return <svg aria-hidden="true" viewBox={`0 0 ${scene.composition.width} ${scene.composition.height}`}
    className="pointer-events-none absolute inset-0 z-[22] h-full w-full overflow-visible">
    {density && <path d={d} fill="none" stroke={color} strokeWidth={guide.influenceWidthPx * 2} strokeOpacity={0.09}
      strokeLinejoin="round" strokeLinecap="round" />}
    <path data-destruction-spline-guide={guide.layerId} data-guide-state={preview ? 'prepared' : 'authored'} data-guide-mode={guide.mode}
      d={d} fill="none" stroke={color} strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    <circle data-destruction-spline-guide-endpoint="start" cx={start.x} cy={start.y} r={4.5 / zoom}
      stroke="#0f172a" fill={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    <circle data-destruction-spline-guide-endpoint="end" cx={end.x} cy={end.y} r={4.5 / zoom}
      stroke={color} fill="#0f172a" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
  </svg>
}
