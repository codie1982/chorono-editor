import type { ChronoScene, Layer, Transform } from '@/lib/types'
import { modifierEditsInputSpline } from '@/lib/modifiers'
import { reconcileModifierLayerPatch } from '@/lib/modifiers/authoring'
import type { ActiveDrag } from '../../types/canvasDragTypes'
import type { CanvasDragPreview, CanvasPointerSample } from './dragTypes'
import { snapToGrid } from '@/lib/canvas/math/coordinateMath'
import { setAnchor, moveAnchor, moveInHandle, moveOutHandle } from '@/lib/path/pathOps'
import { getEditablePath, withEditedPath } from '@/lib/path/editablePath'
import { moveSplinePoint, moveSplineHandle } from '@/lib/spline'
import { splineSelectionMatrix, transformSplineSelection } from '@/lib/spline/selection'
import { angleDegFromPivot, wrapAngle180 } from '@/lib/canvas/math/rotateMath'
import { moveSplinePoints } from '@/lib/spline/edit/moveSplinePoints'
import { calculateAnchorMove } from '@/lib/canvas/math/anchorMath'
import { calculateResize } from '@/lib/canvas/math/resizeMath'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { MAX_MODEL_BOX_SIDE } from '@/lib/model3d/source/modelDefaults'
import { isModelBoxLocked } from '@/lib/model3d/source/modelBoxSizing'
import { resizeHandlePoint, snapResizeHandle, reachedResizeGuides } from '@/lib/canvas/math/resizeSnapping'
import type { SnapResult, Vec2 } from '@/lib/snap/SnapCandidate'
import { makeTransformMeshGeometryCmd } from '@/lib/editor/modifiers/commands'
import { nearestSplineVertex } from '@/lib/snap/splineVertexSnap'
import type { SplineVertexTarget } from '@/lib/snap/SnapCandidate'
import { constrainAxisDelta } from '@/lib/canvas/math/transformAxes'
import { resizeCenteredOrigin } from '@/lib/editor/layerTransforms'
import { measureTextLayout } from '@/lib/text/measureText'

type GeometryDrag = Exclude<ActiveDrag, { kind: 'move' | 'rotate' | 'scaleAxis' }>
interface GeometryPreviewInput {
  base: ChronoScene
  drag: GeometryDrag
  event: CanvasPointerSample
  delta: { x: number; y: number }
  snap: { grid: boolean; pixel: boolean; size: number }
  resolveSnap?: (point: Vec2) => SnapResult
  componentVertices?: readonly SplineVertexTarget[]
  componentSpace?: 'local' | 'scene'
  snapRadiusWorld?: number
}

/** Pure path/spline/anchor/size preview from the gesture's immutable baseline.
 * Geometry deltas use the complete displayed inverse; path points keep their
 * existing topology and custom pivot. No per-frame geometry is accumulated. */
export function previewGeometryDrag({ base, drag, event, delta, snap, resolveSnap, componentVertices, componentSpace,snapRadiusWorld = 0 }: GeometryPreviewInput): CanvasDragPreview {
  const original = drag.originalLayer
  if (
    (delta.x || delta.y) &&
    (drag.kind === 'splinePoint' ||
      ((drag.kind === 'meshGeometry' || drag.kind === 'splineGeometry') && drag.operation === 'move'))
  ) {
    const world = drag.worldToLocal.invert(),
      start = world.applyToPoint(drag.kind === 'splinePoint' ? { x: drag.startX, y: drag.startY } : drag.startLocal)
    const pointer = { x: start.x + delta.x, y: start.y + delta.y }
    let target: Vec2 | undefined = nearestSplineVertex(componentVertices ?? [], pointer, snapRadiusWorld)
    if (!target && snap.grid && snap.size > 0) {
      const local = componentSpace === 'local',
        p = local ? drag.worldToLocal.applyToPoint(pointer) : pointer
      const rounded = { x: Math.round(p.x / snap.size) * snap.size, y: Math.round(p.y / snap.size) * snap.size }
      const candidate = local ? world.applyToPoint(rounded) : rounded
      if (Math.hypot(candidate.x - pointer.x, candidate.y - pointer.y) <= snapRadiusWorld) target = candidate
    }
    if (target) delta = { x: target.x - start.x, y: target.y - start.y }
  }
  if (drag.kind === 'pathPoint') {
    const previous = getEditablePath(original)
    const anchor = previous?.anchors[drag.anchorIndex]
    if (!anchor || !previous) return previewLayer(base, original, original, [])
    const step = snap.grid && snap.size > 0 ? snap.size : snap.pixel ? 1 : 0
    if (drag.part === 'anchor' && step && (delta.x || delta.y)) {
      const start = drag.worldToLocal.invert().applyToPoint(anchor)
      delta = { x: snapToGrid(start.x + delta.x, step) - start.x, y: snapToGrid(start.y + delta.y, step) - start.y }
    }
    const local = drag.worldToLocal.applyToVector(delta)
    const source = event.altKey && drag.part !== 'anchor' ? setAnchor(previous, drag.anchorIndex, { pointType: 'corner' }) : previous
    const incoming = drag.part === 'inHandle'
    const position = { x: (incoming ? anchor.inX : anchor.outX) ?? anchor.x, y: (incoming ? anchor.inY : anchor.outY) ?? anchor.y }
    const offset = constrainPenAngle(position.x + local.x - anchor.x, position.y + local.y - anchor.y, event.shiftKey)
    const path = drag.part === 'anchor'
      ? (drag.anchorIndices ?? [drag.anchorIndex]).reduce((current, index) => moveAnchor(current, index, local.x, local.y), previous)
      : (incoming ? moveInHandle : moveOutHandle)(source, drag.anchorIndex, anchor.x + offset.x, anchor.y + offset.y)
    if (!changedRecord(previous, path)) return previewLayer(base, original, original, [])
    return previewLayer(base, original, withEditedPath(original, path), [original.type === 'pathStroke' ? 'pathStroke.path.customPath' : 'path'])
  }
  if (drag.kind === 'splineGeometry' || drag.kind === 'meshGeometry') {
    const constrained = drag.operation === 'move' ? constrainAxisDelta(delta, drag.axisLock, event.shiftKey, drag.axisFrame) : { dx: delta.x, dy: delta.y }
    const local = drag.worldToLocal.applyToVector({ x: constrained.dx, y: constrained.dy }), { pivot, startLocal } = drag
    const end = { x: startLocal.x + local.x, y: startLocal.y + local.y }
    const angle = wrapAngle180(angleDegFromPivot(pivot.x, pivot.y, end.x, end.y) - angleDegFromPivot(pivot.x, pivot.y, startLocal.x, startLocal.y))
    const initialRadius = Math.hypot(startLocal.x - pivot.x, startLocal.y - pivot.y)
    const scale = Math.max(.01, Math.hypot(end.x - pivot.x, end.y - pivot.y) / Math.max(1e-6, initialRadius))
    const transform = drag.operation === 'move' ? { x: local.x, y: local.y }
      : drag.operation === 'rotate' ? { rotation: event.shiftKey ? Math.round(angle / 15) * 15 : angle }
      : { scaleX: scale, scaleY: scale }
    if (drag.kind === 'meshGeometry') {
      const settings = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1,
        pivotX: pivot.x, pivotY: pivot.y, ...transform }
      if (!settings.x && !settings.y && !settings.rotation && settings.scaleX === 1 && settings.scaleY === 1)
        return previewLayer(base, original, original, [])
      const command = makeTransformMeshGeometryCmd(base, original.id, drag.modifierId, settings, drag.vertexIds, drag.weights)
      const scene = command.execute(base), next = scene.layers.find(layer => layer.id === original.id)!
      return { ...previewLayer(base, original, next, ['modifierStack'], `Edit Mesh · ${drag.operation}`), scene, geometryCommand: command }
    }
    if (!original.spline) return previewLayer(base, original, original, [])
    if (drag.pointPose) {
      const matrix = splineSelectionMatrix(transform, pivot)
      return pointPosePreview(base, original, drag.pointPose.positions, point => matrix.applyToPoint(point))
    }
    const spline = transformSplineSelection(original.spline, new Set(drag.pointIds), transform, pivot)
    return previewLayer(base, original, { ...original, spline }, changedRecord(original.spline, spline) ? ['spline'] : [],
      drag.operation === 'rotate' ? `${(transform.rotation ?? angle).toFixed(1)}°` : drag.operation === 'scale' ? `${(scale * 100).toFixed(1)}%` : `${local.x.toFixed(1)}, ${local.y.toFixed(1)} px`)
  }
  if (drag.kind === 'splinePoint' || drag.kind === 'splineHandle') {
    if (!original.spline) return previewLayer(base, original, original, [])
    const constrained = constrainAxisDelta(delta, null, event.shiftKey, drag.axisFrame)
    const local = drag.worldToLocal.applyToVector({ x: constrained.dx, y: constrained.dy })
    if (drag.kind === 'splinePoint' && drag.pointPose)
      return pointPosePreview(base, original, drag.pointPose.positions, point => ({ x: point.x + local.x, y: point.y + local.y }))
    if (drag.kind === 'splineHandle' && drag.pointPose)
      return splinePosePreview(base, original, 'handles', drag.pointPose.positions,
        drag.pointPose.move({ x: drag.startX + local.x, y: drag.startY + local.y }))
    const spline = drag.kind === 'splinePoint'
      ? drag.pointIds ? moveSplinePoints(original.spline, drag.pointIds, local.x, local.y) : moveSplinePoint(original.spline, drag.pointId, drag.startX + local.x, drag.startY + local.y)
      : moveSplineHandle(original.spline, drag.pointId, drag.handleKind, drag.startX + local.x, drag.startY + local.y)
    return previewLayer(base, original, { ...original, spline }, changedRecord(original.spline, spline) ? ['spline'] : [])
  }
  if (drag.kind === 'newAnchorDraw') {
    const provisional = base.layers.find(layer => layer.id === drag.layerId)
    const provisionalPath = provisional && getEditablePath(provisional)
    if (!provisionalPath?.anchors[drag.anchorIndex]) return previewLayer(base, original, original, [])
    const direction = drag.worldToLocal?.applyToVector(delta) ?? delta
    const local = constrainPenAngle(direction.x, direction.y, event.shiftKey)
    const smooth = Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) > 5
    const point = { ...provisionalPath.anchors[drag.anchorIndex], x: drag.anchorX, y: drag.anchorY,
      ...(smooth ? { outX: drag.anchorX + local.x, outY: drag.anchorY + local.y,
        inX: drag.anchorX - local.x, inY: drag.anchorY - local.y, pointType: 'smooth' as const }
        : { pointType: 'corner' as const }) }
    const path = { ...provisionalPath, anchors: provisionalPath.anchors.map((anchor, index) => index === drag.anchorIndex ? point : anchor) }
    // Preserve the custom pivot. Geometry insertion must not implicitly move
    // the anchor on rotated/scaled or animated layers.
    return previewLayer(base, original, withEditedPath(original, path), [original.type === 'pathStroke' ? 'pathStroke.path.customPath' : 'path'],
      smooth ? `Smooth · ${Math.round(Math.hypot(local.x, local.y))}px` : 'Corner')
  }
  if (drag.kind === 'anchor') {
    const result = calculateAnchorMove({ ...drag.displayTransform, dx: delta.x, dy: delta.y,
      parentWorld: drag.parentWorld, snapGrid: snap.grid, snapPixel: snap.pixel, gridSize: snap.size })
    return previewTransform(base, original, drag.displayTransform, { ...drag.displayTransform, ...result },
      `Anchor  ${Math.round(result.anchorX)}, ${Math.round(result.anchorY)}`)
  }

  const startSize = drag.textSize ?? original.size
  if (!startSize || isModelBoxLocked(original)) return previewLayer(base, original, original, [])
  const text = original.type === 'text' ? original.text : undefined
  const displayed = drag.displayTransform ?? original.transform
  const local = drag.worldToLocal?.applyToVector(delta) ?? delta
  const lockAspect = event.metaKey || event.ctrlKey
  const proportional = !!text || lockAspect
  const centered = lockAspect && event.shiftKey
  const multiplier = centered ? 2 : 1
  const input = { x: 0, y: 0, width: startSize.width, height: startSize.height,
    anchorX: displayed.anchorX, anchorY: displayed.anchorY, handle: drag.handle, dx: local.x * multiplier, dy: local.y * multiplier,
    proportional, snapPixel: snap.pixel, minSize: text ? 1 : 4,

    maxSize: original.type === 'model3d' ? MAX_MODEL_BOX_SIDE : undefined,
    boundsWidth: Number.MAX_SAFE_INTEGER, boundsHeight: Number.MAX_SAFE_INTEGER }
  let fontSize: number | undefined
  const measureResize = (sample: typeof input) => {
    const proposed = calculateResize(sample)
    if (!text) return proposed
    // The affine handle solver gives a uniform scale. Measure the actual font
    // afterward because fixed letter spacing and pixel rounding affect bounds.
    const scaled = Math.round(text.fontSize * proposed.width / startSize.width * 100) / 100
    fontSize = Math.max(1, Math.min(Math.max(1024, text.fontSize), scaled))
    return { ...proposed, ...(fontSize === text.fontSize ? startSize : measureTextLayout({ ...text, fontSize }, base.assets)) }
  }
  let size = measureResize(input)
  const matrix = drag.worldToLocal?.invert()
  const offsetFor = (value: typeof size) => ({
    x: centered || proportional && !/[we]/.test(drag.handle) ? (startSize.width - value.width) / 2
      : drag.handle.includes('w') ? startSize.width - value.width : 0,
    y: centered || proportional && !/[ns]/.test(drag.handle) ? (startSize.height - value.height) / 2
      : drag.handle.includes('n') ? startSize.height - value.height : 0,
  })
  const localHandle = (value: typeof size) => resizeHandlePoint({ ...value,
    ...offsetFor(value) }, drag.handle)
  let candidateGuides: CanvasDragPreview['guides'] = []
  if (matrix && resolveSnap) {
    const originalHandle = resizeHandlePoint({ x: 0, y: 0, ...startSize }, drag.handle)
    const direction = proportional ? { x: (drag.handle.includes('w') ? -1 : drag.handle.includes('e') ? 1 : 0) * startSize.width,
      y: (drag.handle.includes('n') ? -1 : drag.handle.includes('s') ? 1 : 0) * startSize.height }
      : drag.handle.length === 1 ? { x: 'ew'.includes(drag.handle) ? 1 : 0, y: 'ns'.includes(drag.handle) ? 1 : 0 } : null
    const acquired = snapResizeHandle(matrix.applyToPoint(localHandle(size)), direction && matrix.applyToVector(direction), snapRadiusWorld, resolveSnap)
    if (acquired.guides.length) {
      const endpoint = drag.worldToLocal!.applyToPoint(acquired.point)
      size = measureResize({ ...input, dx: (endpoint.x - originalHandle.x) * multiplier, dy: (endpoint.y - originalHandle.y) * multiplier, snapPixel: false })
      candidateGuides = reachedResizeGuides(matrix.applyToPoint(localHandle(size)), acquired.guides)
    }
  }
  const { x: left, y: top } = offsetFor(size)
  const shift = Matrix2D.rotation(displayed.rotationDeg).scale(displayed.scaleX, displayed.scaleY).applyToVector({ x: left, y: top })
  const moved = { ...displayed, x: displayed.x + shift.x, y: displayed.y + shift.y }
  const transform = resizeCenteredOrigin(base, text ? { ...original, size: startSize } : original, size, moved)
  const label = fontSize === undefined ? `W ${Math.round(size.width)}   H ${Math.round(size.height)}` : `${fontSize} px font`
  const preview = previewTransform(base, original, displayed, transform, label)
  const next = preview.changes[0]?.next ?? original
  const properties = [...(preview.changes[0]?.changedProperties ?? [])]
  if (text && fontSize !== undefined) {
    if (fontSize !== text.fontSize) properties.push('text.fontSize')
    preview.overrides.set(`layers.${original.id}.text.fontSize`, fontSize)
  } else {
    if (size.width !== startSize.width) properties.push('size.width')
    if (size.height !== startSize.height) properties.push('size.height')
  }
  const result = previewLayer(base, original, { ...next, ...(text && fontSize !== undefined ? { text: { ...text, fontSize } } : {}),
    size: { ...original.size, width: size.width, height: size.height } }, properties, preview.label, preview.overrides)
  return { ...result, guides: candidateGuides, snapPoint: candidateGuides.length && matrix ? matrix.applyToPoint(localHandle(size)) : undefined }
}

/** Select only changed displayed channels, leaving authored fallback values on
 * all other channels untouched. Anchor edits use the native non-keyed fields. */
function previewTransform(base: ChronoScene, original: Layer, before: Transform, after: Transform, label: string): CanvasDragPreview {
  const next = { ...original, transform: { ...original.transform } }, overrides = new Map<string, number>(), properties: string[] = []
  for (const key of ['x', 'y', 'anchorX', 'anchorY'] as const) {
    if (Math.abs(after[key] - before[key]) <= 1e-8) continue
    next.transform[key] = after[key]
    properties.push(`transform.${key}`)
    overrides.set(`layers.${original.id}.transform.${key}`, after[key])
  }
  return previewLayer(base, original, next, properties, label, overrides)
}

/** Keep source replacement and the explicit edited-path list in one preview. */
function previewLayer(base: ChronoScene, prev: Layer, next: Layer, properties: readonly string[], label?: string,
  overrides = new Map<string, number>()): CanvasDragPreview {
  const preview = properties.includes('spline') && modifierEditsInputSpline(prev)
    ? reconcileModifierLayerPatch(prev, { spline: next.spline }) : next
  return { scene: properties.length ? { ...base, layers: base.layers.map(layer => layer.id === next.id ? preview : layer) } : base,
    changes: properties.length ? [{ prev, next, changedProperties: properties }] : [], overrides, guides: [], label }
}

/** Geometry records are bounded source JSON; compare content to avoid no-op undo. */
function changedRecord(before: unknown, after: unknown): boolean { return JSON.stringify(before) !== JSON.stringify(after) }

/** Build the translated point pose consumed at gesture commit. */
function pointPosePreview(base: ChronoScene, layer: Layer, initial: ReadonlyMap<string, Vec2>, transform: (point: Vec2) => Vec2): CanvasDragPreview {
  const positions = new Map<string, Vec2>()
  initial.forEach((point, id) => positions.set(id, transform(point)))
  return splinePosePreview(base, layer, 'points', initial, positions)
}

/** Display the same layer-local coordinates consumed by the source key command. */
function splinePosePreview(base: ChronoScene, layer: Layer, family: 'points' | 'handles',
  initial: ReadonlyMap<string, Vec2>, positions: ReadonlyMap<string, Vec2>): CanvasDragPreview {
  const overrides = new Map<string, number>()
  let changed = false
  positions.forEach((next, id) => {
    const point = initial.get(id)!
    const target = `layers.${layer.id}.spline.${family}.${id}`
    overrides.set(target + '.x', next.x)
    overrides.set(target + '.y', next.y)
    changed ||= Math.abs(next.x - point.x) > 1e-9 || Math.abs(next.y - point.y) > 1e-9
  })
  return { scene: base, changes: changed ? [{ prev: layer, next: layer }] : [], overrides, guides: [], splinePointPositions: positions }
}

/** Constrain a pen handle in local coordinates without altering its length. */
function constrainPenAngle(x: number, y: number, shift: boolean) {
  if (!shift) return { x, y }
  const angle = snapToGrid(Math.atan2(y, x), Math.PI / 12), length = Math.hypot(x, y)
  return { x: Math.cos(angle) * length, y: Math.sin(angle) * length }
}
