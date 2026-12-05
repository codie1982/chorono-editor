import type { AnimatableValue, Layer, Timeline } from '../../types'
import type { SplinePathData } from '../../types/spline'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import { splineCoordinateAddress } from './splineCoordinateAddress'
import { moveSplineHandle } from '../edit/mutations'

type CoordinateFamily = 'points' | 'handles'

/** Keep an existing vector channel and its explicitly addressed axes. New
 * native coordinate tracks use independent scalar axes in layer-local pixels. */
function coordinatePaths(layer: Layer, family: CoordinateFamily, ids: readonly string[], timeline?: Timeline): string[] {
  const prefix = `layers.${layer.id}.`
  const tracked = new Set(timeline?.tracks.filter(track => track.target.startsWith(prefix)).map(track => track.target.slice(prefix.length)))
  return ids.flatMap(id => {
    const path = `spline.${family}.${id}`
    const axes = [path + '.x', path + '.y']
    return tracked.has(path) ? [path, ...axes.filter(axis => tracked.has(axis))] : axes
  })
}

/** Stable layer-local position paths for existing anchors, in contour order.
 * Use the historical vector channel if present, otherwise independent X/Y.
 * A legacy vector plus one overriding axis keeps both channels addressable. */
export function splinePointPositionPaths(layer: Layer, ids: readonly string[], timeline?: Timeline): string[] {
  if (!layer.spline || !ids.length) return []
  const selected = new Set(ids)
  return coordinatePaths(layer, 'points', Object.values(layer.spline.contours).flatMap(contour =>
    contour.pointIds.filter(id => selected.has(id))), timeline)
}

/** Author only extant handle IDs, preserving caller order and legacy tracks. */
export function splineHandlePositionPaths(layer: Layer, ids: readonly string[], timeline?: Timeline): string[] {
  return coordinatePaths(layer, 'handles', ids.filter(id => !!layer.spline?.handles[id]), timeline)
}

/** Serialize a pose into explicit scalar or legacy vector addresses. The pose
 * is in layer-local px and never writes animation or source. */
export function splineCoordinatePoseValues(layerId: string, family: CoordinateFamily, paths: readonly string[], positions: ReadonlyMap<string, Vec2>): Map<string, AnimatableValue> {
  const values = new Map<string, AnimatableValue>()
  for (const path of paths) {
    const address = splineCoordinateAddress(path)
    if (!address || address.family !== family) continue
    const point = positions.get(address.id)
    if (point) values.set(`layers.${layerId}.${path}`, address.component ? point[address.component] : point)
  }
  return values
}

/** Point-only adapter for callers that must never add handle tracks. */
export function splinePointPoseValues(layerId: string, paths: readonly string[], positions: ReadonlyMap<string, Vec2>): Map<string, AnimatableValue> {
  return splineCoordinatePoseValues(layerId, 'points', paths, positions)
}

/** The handle moved by a gesture and an unlocked coupled counterpart. Stable
 * IDs are read from the visible spline pose, including already keyed positions. */
export function splineHandlePoseIds(data: SplinePathData, handleId: string): string[] {
  const handle = data.handles[handleId]
  if (!handle || !data.points[handle.pointId]) return []
  const type = data.points[handle.pointId].type
  const other = type === 'smooth' || type === 'bezier' ? Object.values(data.handles)
    .find(item => item.pointId === handle.pointId && item.kind !== handle.kind && !item.locked) : undefined
  return other ? [handleId, other.id] : [handleId]
}

/** Replay the native Smooth/Bézier/independent handle coupling against the
 * captured, evaluated anchor and handles. Absolute output coordinates use px. */
export function splineHandlePose(data: SplinePathData, handleId: string, ids: readonly string[], position?: Vec2): ReadonlyMap<string, Vec2> {
  const handle = data.handles[handleId]
  if (!handle) return new Map()
  const result = position ? moveSplineHandle(data, handle.pointId, handle.kind, position.x, position.y) : data
  return new Map(ids.map(id => [id, { x: result.handles[id].x, y: result.handles[id].y }]))
}

/** Follow the evaluated translation of each existing point with its authored
 * handle offsets. Explicit handle channels retain their own absolute axes.
 * Point type, ownership, lengths and topology remain authored source. */
export function projectSplinePointHandles(source: SplinePathData, frame: SplinePathData, explicitHandleAxes?: ReadonlyMap<string, number>): SplinePathData {
  let handles: SplinePathData['handles'] | undefined
  for (const [id, handle] of Object.entries(frame.handles)) {
    const point = frame.points[handle.pointId], original = source.points[handle.pointId]
    if (!point || !original || point === original) continue
    const explicit = explicitHandleAxes?.get(id) ?? 0
    const dx = (explicit & 1) ? 0 : point.x - original.x
    const dy = (explicit & 2) ? 0 : point.y - original.y
    if (!dx && !dy) continue
    handles ??= { ...frame.handles }
    handles[id] = { ...handle, x: handle.x + dx, y: handle.y + dy }
  }
  return handles ? { ...frame, handles } : frame
}


/** Readable timeline label for a stable coordinate target. Ordinals follow
 * contour order and are presentational; the portable target retains its ID. */
export function splinePointTrackLabel(layer: Layer, path: string): string | undefined {
  const address = splineCoordinateAddress(path)
  if (!address || !layer.spline?.[address.family][address.id]) return
  const pointId = address.family === 'points' ? address.id : layer.spline.handles[address.id].pointId
  const points = Object.values(layer.spline.contours).flatMap(contour => contour.pointIds)
  const ordinal = points.indexOf(pointId) + 1
  if (!ordinal) return
  const axis = address.component ? ' ' + address.component.toUpperCase() : ' position'
  const handle = address.family === 'handles' ? ' ' + layer.spline.handles[address.id].kind + ' handle' : ''
  return `Point ${ordinal}${handle} ·${axis}`
}
