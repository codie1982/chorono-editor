// ── Path Guide Overlay (BL-66 / BL-67) ───────────────────────────────────────
//
// Editor-only SVG overlay that draws a dashed preview of:
//   • All `pathRole === 'motion'` layers (so the user can see / edit motion
//     guides even though CanvasRenderer skips them in playback)
//   • Eligible Path, Spline, and Path Stroke geometry in path selection mode

'use client'

import type { ChronoScene } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import { createLayerWorldMatrixResolver } from '@/lib/geometry/resolveLayerWorldMatrix'
import { pathToSvgString, transformPathDefinition } from '@/lib/geometry'
import { followPathGeometry, isFollowPathSource, motionSourcePredicate } from '@/lib/path/followPathSource'
import { materializeLayerOverrides } from '@/lib/render/materializeOverrides'

interface PathGuideOverlayProps {
  scene: ChronoScene
  timeMs: number
  overrides?: OverrideMap
  zoom: number
  /** When set, visible compatible layers are offered as clickable pick candidates. */
  pathPickMode: { targetLayerId: string } | null
  /** Id of the path currently under the cursor in pick mode. */
  hoveredPickPathId: string | null
  onHoverPickPath?: (id: string | null) => void
  onAssignPath?: (pathLayerId: string) => void
  /** When false, motion-role guides are not drawn (e.g. during runtime preview). */
  showMotionGuides?: boolean
  /** Editor-only source replaced by the selected follower's visible trajectory. */
  previewedSourceId?: string | null
}

/** Show the original motion guide unless a follower preview already represents
 * it. Explicit selection uses the same geometry as playback. Its transparent
 * continuous 14 CSS-pixel stroke includes the gaps between dashes at any zoom. */
export default function PathGuideOverlay({
  scene, timeMs, overrides, zoom, pathPickMode, hoveredPickPathId, onHoverPickPath, onAssignPath,
  showMotionGuides = true, previewedSourceId,
}: PathGuideOverlayProps) {
  const eligible = pathPickMode ? motionSourcePredicate(scene.layers, pathPickMode.targetLayerId) : isFollowPathSource
  const pathLayers = scene.layers.filter(
    layer => !layer.hidden && (pathPickMode || layer.pathRole === 'motion') && eligible(layer),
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
        if (!pickable && (!isMotionGuide || !showMotionGuides || layer.id === previewedSourceId)) return null
        const matrix = worldFor(layer)
        if (Math.abs(matrix.determinant()) < 1e-9) return null
        const source = overrides ? materializeLayerOverrides(layer, overrides) : layer
        const path = followPathGeometry(source)
        if (!path || !path.commands.some(command => command.type !== 'M' && command.type !== 'Z')) return null
        const d = pathToSvgString(transformPathDefinition(path, matrix))
        const hovered = hoveredPickPathId === layer.id
        const stroke = hovered ? '#F59E0B' : pickable ? '#60A5FA' : '#F59E0B'
        return (
          <g key={layer.id} transform={`scale(${zoom})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={d} vectorEffect="non-scaling-stroke" data-motion-path={layer.id}
              stroke={stroke} strokeWidth={hovered ? 3 : 2} strokeDasharray="6 4"
              opacity={pickable ? 0.95 : 0.7} pointerEvents="none" />
            {pickable && <path d={d} vectorEffect="non-scaling-stroke" data-motion-path-hit={layer.id}
              stroke="transparent" strokeWidth={14} pointerEvents="stroke" style={{ cursor: 'crosshair' }}
              onPointerEnter={() => onHoverPickPath?.(layer.id)}
              onPointerLeave={() => onHoverPickPath?.(null)}
              onPointerDown={event => {
                if (event.button !== 0) return
                event.stopPropagation()
                onAssignPath?.(layer.id)
              }} />}
          </g>
        )
      })}
    </svg>
  )
}
