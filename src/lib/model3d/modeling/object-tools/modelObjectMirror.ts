import { Matrix4 } from 'three'
import type { ModelVector } from '../../content/types'
import type { Model3DData } from '../../types'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { MAX_PRIMITIVE_OBJECTS, assertModelingSource, type PrimitiveObject } from '../poly/primitiveSource'
import { resolvePrimitiveReference } from '../poly/primitiveReference'
import { defaultXFormSettings, XFormModifier } from '../stack/XFormModifier'
import { polyModifierRecords } from '../stack/polyStackSource'
import { mirrorAxes, type MirrorAxis } from '../stack/mirror/mirrorSettings'
import { copyModelObjects } from './copyModelObjects'
import { modelPlacementMatrix, modelScenePlacementMatrix } from './modelPlacementMatrix'

export interface ModelObjectMirrorSettings {
  readonly axes: readonly MirrorAxis[]
  readonly space: 'world' | 'local'
  readonly origin: ModelVector
}

export interface ModelObjectMirrorPlacement {
  readonly sourceId: string
  readonly index: number
  readonly axis: MirrorAxis
  readonly position: ModelVector
  readonly rotation: ModelVector
  /** Mesh-local to scene-local affine for the temporary preview. */
  readonly matrix: readonly number[]
}

export const defaultModelObjectMirror: ModelObjectMirrorSettings = {
  axes: ['x'], space: 'world', origin: { x: 0, y: 0, z: 0 },
}

/** Build one independent reflection per selected axis in X/Y/Z order. Plane
 * coordinates use metres in world axes or the first object's unscaled local
 * frame. An affine reflection F of a placement M is split into a proper TRS
 * (F*M*H) and one local axis reflection H. Since H²=I, the preview F*M
 * matches the committed geometry point for point. No IDs or meshes are made. */
export function prepareModelObjectMirror(data: Model3DData, sourceIds: readonly string[], settings: ModelObjectMirrorSettings) {
  const { axes, origin, space } = settings
  if (!Array.isArray(axes) || !axes.length || new Set(axes).size !== axes.length || axes.some(axis => !mirrorAxes.includes(axis))
    || space !== 'world' && space !== 'local' || mirrorAxes.some(axis => !Number.isFinite(origin?.[axis]) || Math.abs(origin[axis]) > 1e5))
    throw new Error('Choose X, Y or Z and a finite mirror plane in metres.')
  const objects = data.modeling?.objects ?? []
  if (!sourceIds.length || new Set(sourceIds).size !== sourceIds.length
    || objects.length + (data.shapes?.objects.length ?? 0) + sourceIds.length * axes.length > MAX_PRIMITIVE_OBJECTS)
    throw new Error('Mirror requires selected native meshes within the 16-object budget.')
  const selected = sourceIds.map(id => {
    const source = objects.find(object => object.id === id)
    if (!source || source.frozen || source.visible === false) throw new Error('Select visible, unfrozen native meshes to mirror.')
    const resolved = resolvePrimitiveReference(source, objects)
    if (polyModifierRecords(resolved).some(row => row.enabled && row.type === 'subdivision'
      && row.settings.renderLevels !== undefined && row.settings.renderLevels !== row.settings.levels))
      throw new Error('Choose equal viewport and render subdivision levels before Mirror.')
    return source
  })
  const frame = space === 'local' ? modelPlacementMatrix({ ...selected[0], scale: 1 }) : modelScenePlacementMatrix(data).invert()
  const inverse = frame.clone().invert()
  const placements: ModelObjectMirrorPlacement[] = mirrorAxes.flatMap((axis, index) => {
    if (!axes.includes(axis)) return []
    const x = axis === 'x' ? -1 : 1, y = axis === 'y' ? -1 : 1, z = axis === 'z' ? -1 : 1
    const sign = new Matrix4().makeScale(x, y, z)
    const plane = sign.clone().setPosition(axis === 'x' ? 2 * origin.x : 0, axis === 'y' ? 2 * origin.y : 0, axis === 'z' ? 2 * origin.z : 0)
    const operation = frame.clone().multiply(plane).multiply(inverse)
    return selected.map(source => {
      const reflected = operation.clone().multiply(modelPlacementMatrix(source))
      const proper = reflected.clone().multiply(sign)
      const m = proper.elements, position = { x: m[12], y: m[13], z: m[14] }
      if (Object.values(position).some(value => !Number.isFinite(value) || Math.abs(value) > 1e5)) throw new Error('Mirror placement exceeds the native position limit.')
      // Recover XYZ Euler angles from the uniform-scale columns. Using cos(y)
      // retains both angles near gimbal lock. Exactly at lock z is chosen as 0.
      const cy = Math.hypot(m[0], m[4]), locked = cy < 1e-12 * source.scale, degrees = {
        x: (locked ? Math.atan2(m[6], m[5]) : Math.atan2(-m[9], m[10])) * 180 / Math.PI,
        y: Math.atan2(m[8], cy) * 180 / Math.PI,
        z: (locked ? 0 : Math.atan2(-m[4], m[0])) * 180 / Math.PI,
      }
      const rebuilt = modelPlacementMatrix({ position, rotation: degrees, scale: source.scale })
      if (proper.elements.some((value, i) => Math.abs(value - rebuilt.elements[i]) > 1e-8 * Math.max(1, Math.abs(value))))
        throw new Error('The reflected placement cannot be represented by native rotation and scale.')
      return { sourceId: source.id, index, axis, position, rotation: degrees, matrix: reflected.toArray() }
    })
  })
  return { sourceIds: [...sourceIds], placements, newObjects: placements.length }
}

type MirrorCopy = ModelObjectMirrorPlacement & { readonly id: string }

/** Bake an independently editable reflection of every admitted source and axis.
 * Reuses native Copy's asset assignments and budgets, and XForm's normal,
 * winding and UV metadata rules. Source recipes, objects and clip tracks are
 * borrowed unchanged. Each copy runs at the source's authored placement with
 * the evaluated surface and no duplicated animation. Publication is atomic. */
export function copyMirroredModelObjects(data: Model3DData, copies: readonly MirrorCopy[]): Model3DData {
  let result = data
  for (const axis of mirrorAxes) {
    const placements = copies.filter(copy => copy.axis === axis)
    if (!placements.length) continue
    const byId = new Map(placements.map(copy => [copy.id, copy]))
    result = copyModelObjects(result, placements.map(({ sourceId, id }) => ({ sourceId, id })), { x: 0, y: 0, z: 0 })
    const reflected = new XFormModifier({ id: 'object_mirror', type: 'xform', version: 1, enabled: true,
      settings: { ...defaultXFormSettings, scale: { ...defaultXFormSettings.scale, [axis]: -1 } } })
    const objects = result.modeling!.objects.map((object): PrimitiveObject => {
      const copy = byId.get(object.id)
      if (!copy) return object
      const stage = reflected.execute({ ...evaluatePolyObject(object), mask: null }, {})
      const suffix = ' Mirror ' + axis.toUpperCase()
      const source = data.modeling!.objects.find(item => item.id === copy.sourceId)!
      return { ...object, name: source.name.slice(0, 80 - suffix.length) + suffix, position: copy.position, rotation: copy.rotation,
        editableMesh: meshSnapshotToEditableSource(stage.mesh), editPoly: undefined, modifierStack: undefined,
        uv: stage.uv, faceSlots: { ...stage.faceSlots } }
    })
    result = { ...result, version: data.version === 6 ? 6 : 5, modeling: { ...result.modeling!, version: 2, objects } }
  }
  assertModelingSource(result.modeling!)
  return result
}
