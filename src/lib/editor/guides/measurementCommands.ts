import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { createLayerWorldMatrixResolver } from '../../geometry/resolveLayerWorldMatrix'
import { materializeLayerOverrides } from '../../render/materializeOverrides'
import type { Matrix2D } from '../../geometry/Matrix2D'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import { computeSplineBounds, splineToPathDefinition } from '../../spline'
import { bezierPathToPathDefinition } from '../../path/bezierToPathDefinition'
import { circleTangencies, pathTangencies, defaultViewportCalibration, helperPointCount, helperAngle, pixelsPerUnit,
  type ViewportCalibration, type ViewportHelper } from '../../geometry/guides/ViewportMeasurement'
import { assertSceneGuides } from '../../geometry/guides/sceneGuideData'
import { isPhysicsHelperKind } from '../../geometry/guides/physicsHelper'
import type { ChronoScene, Layer } from '../../types'
import { makeSceneMeasurementsCmd } from './SceneGuides'
import { boxGap, type HelperLink } from '../../geometry/guides/helperLinks'
import { boxMeasures, circleMeasures, lineMeasures, triangleMeasures, boundaryMeasures } from '../../geometry/guides/measurementGeometry'
import { helperVertices } from '../../geometry/guides/helperHandles'

export type ViewportHelperEdit =
  | { kind: 'calibrate'; calibration: ViewportCalibration }
  | { kind: 'add'; helper: ViewportHelper }
  | { kind: 'update'; id: string; patch: Partial<Omit<ViewportHelper, 'id' | 'kind' | 'link'>> }
  | { kind: 'link'; id: string; link: HelperLink }
  | { kind: 'unlink'; id: string }
  | { kind: 'setGap'; id: string; lengthPx: number }
  | { kind: 'remove'; id: string }

export interface MeasurementQuery {
  kind: ViewportHelper['kind']
  points: Vec2[]
  layerId?: string
  timeMs?: number
}

/** Explicitly remove a scene's unit override in one reversible source edit.
 * Device preferences stay outside the document, including when undoing. */
export function clearViewportCalibrationCmd(scene: ChronoScene) {
  const source = scene.editorGuides
  if (!source?.calibration) throw new Error('This scene already uses the device settings.')
  const { calibration: _previous, ...rest } = source
  return makeSceneMeasurementsCmd(scene, rest, 'Use device measurement units')
}

/** Edit the optional guide payload in one Undo step. Units are scene-wide.
 * Points are composition pixels; a previously locked helper keeps its points
 * until a separate unlock. A linked helper must be unlinked before movement.
 * Setting a measured horizontal gap translates the second box, never the first. */
export function makeEditViewportHelperCmd(scene: ChronoScene, operation: ViewportHelperEdit): import('../commands-keyframe').EditorCommand {
  assertSceneGuides(scene.editorGuides)
  const source = scene.editorGuides ?? { version: 1 as const, guides: [] }
  const rows = source.helpers ?? []
  if (operation.kind === 'calibrate') return makeSceneMeasurementsCmd(scene, { ...source, calibration: operation.calibration }, 'Set viewport measurement units')
  if (operation.kind === 'add') {
    if (operation.helper.link !== undefined) throw new Error('Add the helper first, then use Snap & Link.')
    return makeSceneMeasurementsCmd(scene, { ...source, helpers: [...rows, operation.helper] }, 'Add viewport helper')
  }
  const before = rows.find(item => item.id === operation.id)
  if (!before) throw new Error('Viewport helper no longer exists.')
  if (operation.kind === 'link' || operation.kind === 'unlink') {
    if (before.locked) throw new Error('Unlock this helper before linking it.')
    if (operation.kind === 'link' && before.link) throw new Error('Unlink the existing source first.')
    if (operation.kind === 'link' && !operation.link) throw new Error('Choose a link source.')
    const { link: _link, ...rest } = before
    const replacement = operation.kind === 'link' ? { ...rest, link: operation.link } : rest
    return makeSceneMeasurementsCmd(scene, { ...source, helpers: rows.map(row => row.id === before.id ? replacement : row) },
      operation.kind === 'link' ? 'Snap & Link' : 'Unlink helper')
  }
  if (operation.kind === 'setGap') {
    const { link } = before
    if (before.locked || link?.kind !== 'measurement' || !Number.isFinite(operation.lengthPx) || operation.lengthPx < 0)
      throw new Error('Select an unlocked box measurement and enter a nonnegative gap.')
    const first = rows.find(row => row.id === link.source), second = rows.find(row => row.id === link.other)
    if (!first || !second || second.locked || second.link) throw new Error('Unlock or unlink the second box before editing the gap.')
    const [start, end] = boxGap(first,second)
    const sign = first.points[0].x + first.points[1].x < second.points[0].x + second.points[1].x ? 1 : -1
    const dx = start.x + sign * operation.lengthPx - end.x
    return makeEditViewportHelperCmd(scene, { kind:'update', id:second.id, patch:{points:second.points.map(p=>({...p,x:p.x+dx}))} })
  }
  if (operation.kind === 'remove') return makeSceneMeasurementsCmd(scene, { ...source, helpers: rows.filter(row => row.id !== before.id) }, 'Remove viewport helper')
  if (operation.kind !== 'update' || 'link' in operation.patch) throw new Error('Use the explicit link or unlink operation.')
  const { points, locked, hidden, color, physics, name, circleLabels, linePurpose } = operation.patch
  if (before.locked && points && (before.points.length !== points.length ||
      before.points.some((point, index) => point.x !== points[index]?.x || point.y !== points[index]?.y)))
    throw new Error('Unlock this viewport helper before moving it.')
  if (before.locked && physics && (before.physics?.layerId !== physics.layerId || before.physics?.magnitude !== physics.magnitude
    || before.physics?.radiusPx !== physics.radiusPx)) throw new Error('Unlock this viewport helper before changing its physics settings.')
  if (physics?.layerId && physics.layerId !== before.physics?.layerId && !scene.layers.some(layer => layer.id === physics.layerId))
    throw new Error('Choose a Collider layer that still exists.')
  const updated = { ...before, points: points ?? before.points, locked: locked ?? before.locked, hidden: hidden ?? before.hidden,
    ...(operation.patch.sides !== undefined && { sides: operation.patch.sides }),
    ...(operation.patch.lengthLocked !== undefined && { lengthLocked: operation.patch.lengthLocked }),
    ...(name === undefined ? {} : { name }), ...(circleLabels === undefined ? {} : { circleLabels }),
    ...(linePurpose === undefined ? {} : { linePurpose }),
    ...(color === undefined ? {} : { color }), ...(physics === undefined ? {} : { physics }) }
  return makeSceneMeasurementsCmd(scene, { ...source, helpers: rows.map(row => row.id === updated.id ? updated : row) }, 'Edit viewport helper')
}

/** Keep the source check and the viewport in sync for both serialized shape fields. */
function tangentShapeKind(layer: Layer) {
  const kind = layer.shapeKind ?? layer.shape
  return kind === 'circle' || kind === 'ellipse' ? kind : undefined
}

/** Return contacts in composition pixels using the evaluated layer's local geometry.
 * As in ShapeToPathConverter, Circle is inscribed in its box. Ellipse is circular
 * only when its axes agree within 1e-8 px. Affine transforms preserve tangency.
 * Outlined splines and paths use the bounded Bézier query. Singular frames and
 * unsupported shapes have no contacts. */
export function layerTangentContacts(layer: Layer, matrix: Matrix2D, origin: Vec2): Vec2[] {
  if (Math.abs(matrix.determinant()) < 1e-9) return []
  const spline = layer.spline
  const [object, other] = Object.values(spline?.subShapes ?? {})
  const circle = object && !other && object.kind === 'circle' && !object.editable && spline ? computeSplineBounds(spline) : null
  const kind = tangentShapeKind(layer)
  const size = layer.size
  const circleBox = circle ?? (size && (kind === 'circle' || (kind === 'ellipse' && Math.abs(size.width - size.height) < 1e-8))
    ? { x: 0, y: 0, ...size } : null)
  if (circleBox) return circleTangencies({ x: circleBox.x + circleBox.width / 2, y: circleBox.y + circleBox.height / 2 },
    Math.min(circleBox.width, circleBox.height) / 2, matrix.invert().applyToPoint(origin)).map(candidate => matrix.applyToPoint(candidate))
  const path = spline ? splineToPathDefinition(spline) : layer.path ? bezierPathToPathDefinition(layer.path) : undefined
  return path ? pathTangencies(path, matrix, origin) : []
}

/** Query distances/dimensions in pixels and the user's calibrated unit.
 * Angles are in degrees, with null for zero-length rays. Tangent queries
 * use one origin and an evaluated flat layer at composition time, returning
 * candidate contact positions; an ordinary tangent annotation uses two points. */
export function measureViewport(scene: ChronoScene, query: MeasurementQuery) {
  const { points, kind, layerId, timeMs = 0 } = query
  if (isPhysicsHelperKind(kind)) throw new Error('Physics helpers are not measurement queries.')
  const seekTangencies = kind === 'tangent' && layerId !== undefined
  const count = seekTangencies ? 1 : helperPointCount[kind]
  assertSceneGuides({ version: 1, guides: [], helpers: [{ id: 'measure', kind: seekTangencies ? 'point' : kind, points }] })
  if (points.length !== count || !Number.isFinite(timeMs) || timeMs < 0) throw new Error('Invalid measurement points or composition time.')
  const calibration = scene.editorGuides?.calibration ?? defaultViewportCalibration
  const scale = pixelsPerUnit(calibration)
  const length = (pixels: number) => ({ pixels, value: pixels / scale, unit: calibration.unit })
  const [a, b, c] = points
  if (seekTangencies) {
    const layer = scene.layers.find(item => item.id === layerId)
    if (!layer || !(layer.spline || layer.path || tangentShapeKind(layer)))
      throw new Error('Choose a circle, spline or path as the tangent source.')
    const { overrides } = evaluateSceneFrame(scene, timeMs)
    const resolve = createLayerWorldMatrixResolver(scene, timeMs, overrides)
    return { kind, contacts: layerTangentContacts(materializeLayerOverrides(layer, overrides), resolve(layer), a) }
  }
  if (kind === 'point') return { kind, point: { ...a }, x: length(a.x), y: length(a.y) }
  if (kind === 'angle') return { kind, degrees: helperAngle(a, b, c) }
  const area = (px: number | null) => px === null ? null : { squarePixels: px, value: px / scale ** 2, unit: calibration.unit + '²' }
  if (kind === 'box' || kind === 'ellipse') {
    const box = boxMeasures(a,b)
    return kind === 'ellipse' ? {kind, rx:length(box.width), ry:length(box.height), area:area(Math.PI*box.area)} :
      { kind, width: length(box.width), height: length(box.height), area: area(box.area), perimeter:length(box.perimeter) }
  }
  if (kind === 'triangle') {
    const tri = triangleMeasures(a,b,c)
    return {kind, area:area(tri.area), angles:tri.angles, base:length(tri.base), height:tri.height === null ? null : length(tri.height)}
  }
  if (kind === 'polygon') {
    const outline = boundaryMeasures(helperVertices({id:'measure',kind,points}),true)
    return {kind, area:area(outline.area), perimeter:outline.length === null ? null : length(outline.length)}
  }
  if (kind === 'circle') {
    const circle = circleMeasures(a,b)
    return { kind, radius: length(circle.radius), diameter: length(circle.diameter), area:area(circle.area), circumference:length(circle.circumference) }
  }
  return { kind, length: length(lineMeasures(a,b).length) }
}
