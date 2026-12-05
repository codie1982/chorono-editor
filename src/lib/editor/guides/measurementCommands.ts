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

export type ViewportHelperEdit =
  | { kind: 'calibrate'; calibration: ViewportCalibration }
  | { kind: 'add'; helper: ViewportHelper }
  | { kind: 'update'; id: string; patch: Partial<Pick<ViewportHelper, 'points' | 'locked' | 'hidden' | 'color' | 'physics'>> }
  | { kind: 'remove'; id: string }

export interface MeasurementQuery {
  kind: ViewportHelper['kind']
  points: Vec2[]
  layerId?: string
  timeMs?: number
}

/** Edit the optional guide payload in one Undo step. Units are scene-wide.
 * Points are composition pixels; a previously locked helper keeps its points
 * until a separate unlock. Visibility and explicit removal remain available. */
export function makeEditViewportHelperCmd(scene: ChronoScene, operation: ViewportHelperEdit) {
  assertSceneGuides(scene.editorGuides)
  const source = scene.editorGuides ?? { version: 1 as const, guides: [] }
  const rows = source.helpers ?? []
  if (operation.kind === 'calibrate') return makeSceneMeasurementsCmd(scene, { ...source, calibration: operation.calibration }, 'Set viewport measurement units')
  if (operation.kind === 'add') return makeSceneMeasurementsCmd(scene, { ...source, helpers: [...rows, operation.helper] }, 'Add viewport helper')
  const before = rows.find(item => item.id === operation.id)
  if (!before) throw new Error('Viewport helper no longer exists.')
  if (operation.kind === 'remove') return makeSceneMeasurementsCmd(scene, { ...source, helpers: rows.filter(row => row.id !== before.id) }, 'Remove viewport helper')
  const { points, locked, hidden, color, physics } = operation.patch
  if (before.locked && points && (before.points.length !== points.length ||
      before.points.some((point, index) => point.x !== points[index]?.x || point.y !== points[index]?.y)))
    throw new Error('Unlock this viewport helper before moving it.')
  if (before.locked && physics && (before.physics?.layerId !== physics.layerId || before.physics?.magnitude !== physics.magnitude
    || before.physics?.radiusPx !== physics.radiusPx)) throw new Error('Unlock this viewport helper before changing its physics settings.')
  if (physics?.layerId && physics.layerId !== before.physics?.layerId && !scene.layers.some(layer => layer.id === physics.layerId))
    throw new Error('Choose a Collider layer that still exists.')
  const updated = { ...before, points: points ?? before.points, locked: locked ?? before.locked, hidden: hidden ?? before.hidden,
    ...(color === undefined ? {} : { color }), ...(physics === undefined ? {} : { physics }) }
  return makeSceneMeasurementsCmd(scene, { ...source, helpers: rows.map(row => row.id === updated.id ? updated : row) }, 'Edit viewport helper')
}

/** Resolve tangent contacts of the displayed flat geometry in composition
 * pixels. Generated circles use analytic affine tangency; outlined splines and
 * Paths use the bounded Bézier query. A singular frame yields no contacts. */
export function layerTangentContacts(layer: Layer, matrix: Matrix2D, origin: Vec2): Vec2[] {
  if (Math.abs(matrix.determinant()) < 1e-9) return []
  const spline = layer.spline
  const [object, other] = Object.values(spline?.subShapes ?? {})
  const circle = object && !other && object.kind === 'circle' && !object.editable && spline ? computeSplineBounds(spline) : null
  const size = (layer.shapeKind ?? layer.shape) === 'ellipse' ? layer.size : undefined
  const circleBox = circle ?? (size && Math.abs(size.width - size.height) < 1e-8 ? { x: 0, y: 0, ...size } : null)
  if (circleBox) return circleTangencies({ x: circleBox.x + circleBox.width / 2, y: circleBox.y + circleBox.height / 2 },
    circleBox.width / 2, matrix.invert().applyToPoint(origin)).map(candidate => matrix.applyToPoint(candidate))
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
    if (!layer || !(layer.spline || layer.path || (layer.shapeKind ?? layer.shape) === 'ellipse'))
      throw new Error('Choose a circle, spline or path as the tangent source.')
    const { overrides } = evaluateSceneFrame(scene, timeMs)
    const resolve = createLayerWorldMatrixResolver(scene, timeMs, overrides)
    return { kind, contacts: layerTangentContacts(materializeLayerOverrides(layer, overrides), resolve(layer), a) }
  }
  if (kind === 'point') return { kind, point: { ...a }, x: length(a.x), y: length(a.y) }
  if (kind === 'angle') return { kind, degrees: helperAngle(a, b, c) }
  if (kind === 'box') return { kind, width: length(Math.abs(b.x - a.x)), height: length(Math.abs(b.y - a.y)) }
  if (kind === 'circle') {
    const radius = Math.hypot(b.x - a.x, b.y - a.y)
    return { kind, radius: length(radius), diameter: length(radius * 2) }
  }
  return { kind, length: length(Math.hypot(b.x - a.x, b.y - a.y)) }
}
