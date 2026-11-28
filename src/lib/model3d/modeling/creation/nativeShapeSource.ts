import { Vector3 } from 'three'
import type { Model3DData } from '../../types'
import type { ModelInventory, ModelVector } from '../../content/types'
import { withModelContent } from '../../content/modelContent'
import { createEllipseSpline } from '../../../spline/primitives/createEllipseSpline'
import { createRectangleSpline } from '../../../spline/primitives/createRectangleSpline'
import { spline2DTo3D, type Curve3D } from '../spline/spline3dSource'
import { modelPlacementMatrix } from '../object-tools/modelPlacementMatrix'

export const SHAPE_SELECTION_INSTANCE = '@shape'
export type NativeShapeKind = 'rectangle' | 'circle' | 'ellipse'
export interface NativeShapeObject {
  id: string; name: string; kind: NativeShapeKind; width: number; height: number
  position: ModelVector; rotation: ModelVector; scale: number; color: string
  visible?: boolean; frozen?: boolean; renderable?: boolean
}
export interface NativeShapeSource { version: 1; objects: NativeShapeObject[] }
/** Validate parametric curve source in metres. Curves have no fabricated faces,
 * UVs or skin weights; their derived cubic segments are runtime-only snapshots. */
export function assertNativeShapes(source: NativeShapeSource): void {
  if (!source || source.version !== 1 || Object.keys(source).sort().join(',') !== 'objects,version' || !Array.isArray(source.objects) || source.objects.length > 16) throw new Error('Invalid native Shape source/budget.')
  const ids = new Set<string>()
  for (const o of source.objects) {
    if (!o || Object.keys(o).some(k => !['id', 'name', 'kind', 'width', 'height', 'position', 'rotation', 'scale', 'color', 'visible', 'frozen', 'renderable'].includes(k))
      || typeof o.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(o.id) || ids.has(o.id) || typeof o.name !== 'string' || !o.name.trim() || o.name.length > 80
      || !['rectangle', 'circle', 'ellipse'].includes(o.kind) || !/^#[0-9a-fA-F]{6}$/.test(o.color)
      || [o.width, o.height].some(n => !Number.isFinite(n) || n < .001 || n > 1000) || o.kind === 'circle' && o.width !== o.height
      || !Number.isFinite(o.scale) || o.scale < .001 || o.scale > 1000
      || [o.position, o.rotation].some(p => !p || Object.keys(p).sort().join(',') !== 'x,y,z' || Object.values(p).some(n => !Number.isFinite(n) || Math.abs(n) > 1e5))
      || [o.visible, o.frozen, o.renderable].some(b => b !== undefined && typeof b !== 'boolean')) throw new Error('Invalid native Shape parameters.')
    ids.add(o.id)
  }
}
/** Add one static native curve through the ordinary versioned model source. */
export function addNativeShape(data: Model3DData, inventory: ModelInventory, object: NativeShapeObject): Model3DData {
  const base = withModelContent(data, inventory), shapes: NativeShapeSource = { version: 1, objects: [...(data.shapes?.objects ?? []), object] }
  assertNativeShapes(shapes)
  if ((base.modeling?.objects.length ?? 0) + shapes.objects.length > 16 || base.modeling?.objects.some(o => o.id === object.id)) throw new Error('Native object budget or identity collision.')
  return { ...base, version: 6, modeling: base.modeling ?? { version: 1, objects: [] }, shapes }
}
/** Immutable validated property edit; missing identities fail before publication. */
export function updateNativeShape(data: Model3DData, id: string, update: (object: NativeShapeObject) => NativeShapeObject): Model3DData {
  if (!data.shapes?.objects.some(o => o.id === id)) throw new Error('The Shape no longer exists.')
  const shapes = { ...data.shapes, objects: data.shapes.objects.map(o => o.id === id ? update(o) : o) }
  assertNativeShapes(shapes); return { ...data, shapes }
}
// The shared 2D primitive factory runs once, outside pointer sampling. Scaling
// these canonical controls preserves its ellipse approximation and stable roles.
const templates = [createRectangleSpline({ width: 2, height: 2 }), createEllipseSpline({ radiusX: 1, radiusY: 1 })].map(s => spline2DTo3D(s, Object.keys(s.contours)[0], 1))
/** Snapshot a Shape as Curve3D for existing Extrude/Lathe/Sweep consumers.
 * Segment IDs derive from source identity/role; optional placement is baked in
 * scene-local metres. No cache, renderer resource or live link is serialized. */
export function nativeShapeCurve(object: NativeShapeObject, placed = false): Curve3D {
  const template = templates[object.kind === 'rectangle' ? 0 : 1], matrix = placed ? modelPlacementMatrix(object) : undefined
  return { version: 1, id: object.id, closed: true, segments: template.segments.map((segment, i) => ({ id: `s${i}`, controls: segment.controls.map(p => {
    const point = new Vector3(p.x * object.width / 2, p.y * object.height / 2, 0)
    if (matrix) point.applyMatrix4(matrix)
    return { x: point.x, y: point.y, z: point.z }
  }) })) }
}
