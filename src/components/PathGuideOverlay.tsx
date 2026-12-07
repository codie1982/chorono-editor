// ── Path Guide Overlay (BL-66 / BL-67) ───────────────────────────────────────
//
// Editor-only SVG overlay that draws a dashed preview of:
//   • All `pathRole === 'motion'` layers (so the user can see / edit motion
//     guides even though CanvasRenderer skips them in playback)
//   • All path layers when `pathPickMode` is active (so the user can click one
//     to assign it as a followPath target)

'use client'

import type { ChronoScene } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import { createLayerWorldMatrixResolver } from '@/lib/geometry/resolveLayerWorldMatrix'
import { pathToSvgString, transformPathDefinition } from '@/lib/geometry'
import { layerRegistry } from '@/lib/registry'
import { materializeLayerOverrides } from '@/lib/render/materializeOverrides'

interface PathGuideOverlayProps {
  scene: ChronoScene
  timeMs: number
  overrides?: OverrideMap
  zoom: number
  /** When set, ALL path layers are shown as clickable pick candidates. */
  pathPickMode: { targetLayerId: string } | null
  /** Id of the path currently under the cursor in pick mode. */
  hoveredPickPathId: string | null
  onHoverPickPath?: (id: string | null) => void
  onAssignPath?: (pathLayerId: string) => void
  /** When false, motion-role guides are not drawn (e.g. during runtime preview). */
  showMotionGuides?: boolean
}

export default function PathGuideOverlay({
  scene, timeMs, overrides, zoom, pathPickMode, hoveredPickPathId, onHoverPickPath, onAssignPath,
  showMotionGuides = true,
}: PathGuideOverlayProps) {
  const pathLayers = scene.layers.filter(
    layer => !layer.hidden && (layer.type === 'path' && (layer.path?.anchors.length ?? 0) >= 2 ||
      !!pathPickMode && layer.type === 'spline' && !!layer.spline),
  )
  if (!pathLayers.length) return null
  const worldFor = createLayerWorldMatrixResolver(scene, timeMs, overrides)

  return (
    <svg
      className="absolute inset-0 z-20 overflow-visible"
      style={{ width: '100%', height: '100%', pointerEvents: 'none' }}
    >
      {pathLayers.map((layer) => {
        const isMotionGuide = layer.pathRole === 'motion'
        const pickable = !!pathPickMode && layer.id !== pathPickMode.targetLayerId
        if (!pickable && !(isMotionGuide && showMotionGuides)) return null
        const matrix = worldFor(layer)
        if (Math.abs(matrix.determinant()) < 1e-9) return null
        const source = overrides ? materializeLayerOverrides(layer, overrides) : layer
        const path = layerRegistry.findForLayer(source)?.toPath?.(source)
        if (!path || !path.commands.some(command => command.type !== 'M' && command.type !== 'Z')) return null
        const d = pathToSvgString(transformPathDefinition(path, matrix))
        const hovered = hoveredPickPathId === layer.id
        const stroke = hovered ? '#F59E0B' : pickable ? '#60A5FA' : '#F59E0B'
        return (
          <path
            key={layer.id}
            d={d} transform={`scale(${zoom})`} vectorEffect="non-scaling-stroke"
            data-motion-path={layer.id}
            fill="none"
            stroke={stroke}
            strokeWidth={hovered ? 3 : 2}
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={pickable ? 0.95 : 0.7}
            style={{
              pointerEvents: pickable ? 'stroke' : 'none',
              cursor: pickable ? 'crosshair' : undefined,
            }}
            onPointerEnter={pickable ? () => onHoverPickPath?.(layer.id) : undefined}
            onPointerLeave={pickable ? () => onHoverPickPath?.(null) : undefined}
            onPointerDown={pickable ? (e) => {
              e.stopPropagation()
              onAssignPath?.(layer.id)
            } : undefined}
          />
        )
      })}
    </svg>
  )
}
