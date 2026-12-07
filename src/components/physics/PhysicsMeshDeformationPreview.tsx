'use client'

import { useEffect, useMemo, useState } from 'react'
import type { MeshDeformationBakePreview } from '@/lib/bake'
import { Mesh2DBoundaryRingExtractor } from '@/lib/geometry/mesh2d'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import type { ChronoScene, Layer } from '@/lib/types'

const boundary = new Mesh2DBoundaryRingExtractor()

/** Read the same detached local-position clip used for publication, with its
 * current source placement in composition pixels. Preview never binds an
 * asset, updates the playhead or writes a scene layer. */
export function PhysicsMeshDeformationPreview({ scene, layer, preview, family }: {
  scene: ChronoScene
  layer: Layer
  preview: MeshDeformationBakePreview
  family: 'Rope' | 'Cloth'
}) {
  const [timeMs, setTimeMs] = useState(0)
  useEffect(() => setTimeMs(0), [preview])
  const geometry = layer.mesh2d?.geometry
  const rings = useMemo(() => geometry && boundary.extract(geometry).map(ring => ring.vertexIndices), [geometry])
  const frame = useMemo(() => {
    if (!rings || !geometry) return null
    const positions = preview.clip.samplePositions(timeMs)
    const matrix = resolveLayerWorldMatrix(layer, scene, timeMs)
    const points = geometry.topology.vertexIds.map((_, index) =>
      matrix.applyToPoint({ x: positions[index * 2], y: positions[index * 2 + 1] }))
    const outline = rings.map(indices => indices.map((index, ordinal) => {
      const point = points[index]
      return `${ordinal ? 'L' : 'M'}${point.x} ${point.y}`
    }).join(' ') + ' Z').join(' ')
    const cloth = family === 'Cloth'
    const triangles = cloth ? trianglePath(geometry.topology.triangleIndices, points) : undefined
    const pins = cloth ? new Set(layer.mesh2d?.pins?.vertexIds) : new Set<string>()
    return { outline, triangles, pins: geometry.topology.vertexIds.flatMap((id, index) => pins.has(id) ? [{ ...points[index], id }] : []) }
  }, [rings, geometry, family, layer, scene, preview, timeMs])
  const cloth = family === 'Cloth'
  return <section aria-label={`${family} simulation preview`}
    data-rope-preview-time={cloth ? undefined : timeMs} data-cloth-preview-time={cloth ? timeMs : undefined}
    className="space-y-2 rounded border border-gray-700 bg-gray-950/60 p-2">
    <svg role="img" aria-label={`Scrubbable ${family} preview`}
      viewBox={`0 0 ${scene.composition.width} ${scene.composition.height}`}
      className="aspect-video w-full rounded border border-gray-800">
      <path data-rope-preview-outline={cloth ? undefined : ''} data-cloth-preview-outline={cloth ? '' : undefined}
        d={frame?.outline ?? ''} fill={cloth ? '#2563eb' : '#38bdf8'} fillRule="evenodd"
        stroke="#e0f2fe" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {frame?.triangles && <path data-cloth-preview-triangles="" d={frame.triangles} fill="none"
        stroke="#bfdbfe" strokeOpacity={0.65} strokeWidth={0.7} vectorEffect="non-scaling-stroke" />}
      {frame?.pins.map(pin => <circle key={pin.id} data-cloth-preview-pin={pin.id}
        cx={pin.x} cy={pin.y} r={3} fill="#fbbf24" stroke="#111827" vectorEffect="non-scaling-stroke" />)}
    </svg>
    <label className="flex flex-col gap-1 text-xs text-gray-300">
      <span>Preview time <output className="ml-2 font-mono">{Math.round(timeMs)} ms</output></span>
      <input type="range" aria-label={`${family} preview time`} min={0} max={preview.report.durationMs} step="any"
        value={timeMs} onChange={event => setTimeMs(Number(event.target.value))}
        className="w-full accent-blue-500 focus-visible:outline-blue-400" />
    </label>
    <p className="text-gray-400">{preview.report.vertexCount} vertices · {preview.report.sampleCount} samples</p>
  </section>
}

/** Draw the authored triangles with deformed vertices in composition space. */
function trianglePath(indices: readonly number[], points: readonly { x: number; y: number }[]): string {
  const paths: string[] = []
  for (let index = 0; index < indices.length; index += 3) {
    const a = points[indices[index]], b = points[indices[index + 1]], c = points[indices[index + 2]]
    paths.push(`M${a.x} ${a.y} L${b.x} ${b.y} L${c.x} ${c.y} Z`)
  }
  return paths.join(' ')
}
