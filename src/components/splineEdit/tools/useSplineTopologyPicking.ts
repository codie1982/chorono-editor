'use client'
import { useMemo, useState } from 'react'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { evaluateBezier } from '@/lib/geometry/bezier/curves'
import { distToSegmentSq } from '@/lib/geometry/segmentDistance'
import { type SplineBoundaryAction, evaluateSplineBoundaryAction } from '@/lib/editor/spline/topologyCommand'
import { readSplineEdgeBoundaries } from '@/lib/editor/spline/edgeBoundaries'
import { splineExtendEndpoint, type SplineEdgeBoundary } from '@/lib/spline/topology/edgeBoundaries'
import { hitTestSplinePoint } from '@/lib/spline/geometry/hitTest'
import { segmentControls } from '@/lib/spline/corners/segmentGeometry'
import type { ChronoScene, Layer } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import type { SplinePick } from '@/lib/spline/selection'
import type { resolveSplineEditGeometry } from '../../canvas/splineEditGeometry'
import type { SplineEditController } from '../useSplineEditSelection'
import type { SplineTopologyActions } from '../useSplineTopologyActions'

interface Options {
  controller: SplineEditController
  enabled: boolean
  layer?: Layer | null
  scene: ChronoScene
  timeMs: number
  overrides?: OverrideMap
  geometry: ReturnType<typeof resolveSplineEditGeometry>
  zoom: number
  perform: SplineTopologyActions['perform']
  warning(message: string): void
}

/** Distance-based pointer picking in composition pixels. A bounding box
 * rejects distant curves before sampling, and the source edge cannot hit itself. */
function nearestBoundary(boundaries: SplineEdgeBoundary[], previous: string, pointer: Vec2, tolerance: number) {
  let nearest: SplineEdgeBoundary | undefined, best = tolerance * tolerance
  for (const boundary of boundaries) {
    if (boundary.sourceEdgeId === previous) continue
    const controls = boundary.controls
    if (controls.every(p => p.x < pointer.x - tolerance) || controls.every(p => p.x > pointer.x + tolerance)
      || controls.every(p => p.y < pointer.y - tolerance) || controls.every(p => p.y > pointer.y + tolerance)) continue
    const steps = controls.length === 2 ? 1 : 16
    let a = controls[0]
    for (let i = 1; i <= steps; i++) {
      const b = i === steps ? controls.at(-1)! : evaluateBezier(controls, i / steps)
      const { dSq } = distToSegmentSq(pointer.x, pointer.y, a.x, a.y, b.x, b.y)
      if (dSq < best) { best = dSq; nearest = boundary }
      a = b
    }
  }
  return nearest
}

type Stage = { scope: object; source: SplineBoundaryAction } | { scope: object; pointId: string }

/** Own transient first picks and hover previews. A different scene, playhead
 * or tool invalidates staged picks. The only source write is the shared native
 * command after a second hit. Geometry previews never enter scene history. */
export function useSplineTopologyPicking(options: Options) {
  const { controller, layer, scene, timeMs, overrides, geometry } = options
  const tool = options.enabled ? controller.pointTool ?? (controller.edgeTool !== 'addVertex' ? controller.edgeTool : null) : null
  const scope = useMemo(() => ({}), [tool, layer?.spline, scene, timeMs, overrides])
  const [stage, setStage] = useState<Stage>()
  const [pointer, setPointer] = useState<Vec2>()
  const first = tool && stage?.scope === scope ? stage : undefined
  const tolerance = 8 / options.zoom

  const boundaryState = useMemo(() => {
    if (!first || !('source' in first) || !layer?.spline || !geometry) return undefined
    try {
      const local = readSplineEdgeBoundaries(scene, layer, timeMs, overrides)
      return { local, world: local.map(boundary => ({ ...boundary, controls: boundary.controls.map(p => geometry.worldMatrix.applyToPoint(p)) })) }
    } catch (error) { return { reason: error instanceof Error ? error.message : String(error) } }
  }, [first, layer, geometry, scene, timeMs, overrides])

  const boundaryKey = pointer && first && 'source' in first && boundaryState?.world
    ? nearestBoundary(boundaryState.world, first.source.edgeId, pointer, tolerance)?.key : undefined
  const preview = useMemo(() => {
    if (!first || !('source' in first) || !layer?.spline || !geometry || !boundaryKey || !boundaryState?.local) return
    const data = layer.spline
    try {
      const result = evaluateSplineBoundaryAction(data, { ...first.source, boundaryKey }, boundaryState.local)
      if (result.data === data) return { reason: result.reason }
      const source = Object.values(data.contours).find(contour => contour.segmentIds.includes(first.source.edgeId))!
      const affected = new Set(first.source.kind === 'extend' ? [first.source.edgeId] : source.segmentIds)
      const kept = new Set([...Array.from(affected), ...result.edgeIds])
      const worldControls = (edges: Iterable<string>, shape: typeof data) => Array.from(edges).filter(id => !!shape.segments[id])
        .map(id => segmentControls(shape, id).map(p => geometry.worldMatrix.applyToPoint(p)))
      return { original: worldControls(affected, data), result: worldControls(first.source.kind === 'extend' ? result.edgeIds : kept, result.data) }
    } catch (error) { return { reason: error instanceof Error ? error.message : String(error) } }
  }, [boundaryKey, boundaryState, first, geometry, layer?.spline])

  const pointId = (p: Vec2, except?: string) => geometry ? hitTestSplinePoint(geometry.worldSpline, p.x, p.y, tolerance, except) : null
  const firstPoint = first && 'pointId' in first ? first.pointId : undefined
  const hoveredPoint = firstPoint && pointer ? pointId(pointer, firstPoint) : undefined
  const points = geometry?.worldSpline.points
  const weldFrom = firstPoint ? points?.[firstPoint] : undefined
  const weldTo = (hoveredPoint ? points?.[hoveredPoint] : undefined) ?? pointer
  const weld = weldFrom && weldTo ? { from: weldFrom, to: weldTo, target: hoveredPoint ? controller.reverseTargetWeld ? weldTo : weldFrom : undefined } : undefined

  const status = tool === 'targetWeld'
    ? firstPoint ? 'Pick the other point to Weld.' : 'Pick the first point to Weld.'
    : first ? preview?.reason ?? boundaryState?.reason ?? 'Pick a boundary on a spline.'
      : tool === 'extend' ? 'Pick an edge near its open end.' : tool === 'trim' ? 'Pick the spline section to remove.' : undefined
  const pointerDown = (p: Vec2, target: SplinePick | null): boolean => {
    if (!tool || !layer?.spline) return false
    setPointer(p)
    try {
      if (tool === 'targetWeld') {
        const id = pointId(p, firstPoint)
        if (!id) throw new Error(firstPoint ? 'Pick a different spline point.' : 'Pick a spline point.')
        if (!firstPoint) setStage({ scope, pointId: id })
        else {
          const pointIds: readonly [string, string] = controller.reverseTargetWeld ? [id, firstPoint] : [firstPoint, id]
          options.perform({ kind: 'targetWeld', pointIds })
          setStage(undefined)
        }
        return true
      }
      if (!first || !('source' in first)) {
        if (target?.kind !== 'edge') throw new Error('Pick an edge in the spline you want to edit.')
        const source = { kind: tool, edgeId: target.id, t: target.t ?? .5 }
        if (tool === 'extend') splineExtendEndpoint(layer.spline, source.edgeId, source.t)
        setStage({ scope, source })
        options.warning('')
        return true
      }
      const hit = boundaryState?.world && nearestBoundary(boundaryState.world, first.source.edgeId, p, tolerance)
      if (!hit) throw new Error(boundaryState?.reason ?? 'Pick a different spline boundary.')
      options.perform({ ...first.source, boundaryKey: hit.key })
      return true
    } catch (error) { options.warning(error instanceof Error ? error.message : String(error)); return true }
  }
  return { tool, status, preview, weld, pointerDown, setPointer }
}

/** Square target cursor anchored at its center, with a dual-contrast outline. */
export const splineTopologyPickCursor = 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2716%27 height=%2716%27%3E%3Cpath d=%27M3 3h10v10H3z%27 fill=%27none%27 stroke=%27white%27 stroke-width=%273%27/%3E%3Cpath d=%27M3 3h10v10H3z%27 fill=%27none%27 stroke=%27black%27/%3E%3C/svg%3E") 8 8, crosshair'
