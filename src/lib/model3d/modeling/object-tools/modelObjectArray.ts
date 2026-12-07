import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { Model3DData } from '../../types'
import type { ModelVector } from '../../content/types'
import { MAX_PRIMITIVE_OBJECTS } from '../poly/primitiveSource'
import { resolvePrimitiveReference } from '../poly/primitiveReference'
import type { ModelObjectCloneMode } from './copyModelObjects'
import { assertModelObjectGrid, defaultModelObjectGrid, resolveModelObjectGrid, type ModelObjectGrid } from './modelObjectGrid'
import { measureJson } from '../../../format/json'
import { modelPlacementMatrix, modelScenePlacementMatrix } from './modelPlacementMatrix'
import { assertModelArrayPattern, defaultModelArrayPattern, resolveModelArrayPattern, type ModelArrayPattern } from './modelArrayPattern'

export interface ModelObjectArrayPlacement {
  readonly index: number; readonly sourceId: string; readonly position: ModelVector; readonly rotation: ModelVector; readonly scale: number
  /** Detached column-major mesh-local to scene-local matrix for wire preview. */
  readonly matrix: readonly number[]
}
export interface ModelObjectArrayPlan {
  readonly pattern: ModelArrayPattern | ModelObjectGrid; readonly space: 'world' | 'local'; readonly cloneMode: ModelObjectCloneMode
  readonly sourceIds: readonly string[]; readonly placements: readonly ModelObjectArrayPlacement[]
  readonly newObjects: number
}

/** Maximum repeats of a selected group, including its existing occurrence.
 * Native shapes and meshes share the scene's capacity. No selection can
 * produce copies. Counts describe source records, independent of materials,
 * coordinates and geometry byte/placement validation. */
export function modelObjectArrayCountLimit(data: Model3DData, sourceCount: number): number {
  const used = (data.modeling?.objects.length ?? 0) + (data.shapes?.objects.length ?? 0)
  return sourceCount > 0 ? 1 + Math.floor(Math.max(0, MAX_PRIMITIVE_OBJECTS - used) / sourceCount) : 1
}

/** Prepare a native selection-group array without allocating copy IDs or mesh
 * payloads. World uses authored scene placement at its pinned content time;
 * local uses the first selected object's full uniform TRS reference frame.
 * A common conjugated operation preserves group arrangement and rotates object
 * orientations radially. Source occupies index0. Count/object/source budgets
 * and exact representable positive uniform TRS reject before command creation.
 * No source mutation. Prepared matrices/records are runtime-only, never JSON. */
export function prepareModelObjectArray(data: Model3DData, objectIds: readonly string[], values: Readonly<Record<string, unknown>> = {}): ModelObjectArrayPlan {
  if (!Array.isArray(objectIds) || objectIds.some(id => typeof id !== 'string') || objectIds.length > MAX_PRIMITIVE_OBJECTS) throw new Error('Array requires explicit native object IDs.')
  const { space = 'world', cloneMode = 'copy', ...parameters } = values
  const pattern = objectArrayPattern(parameters)
  const count = pattern.pattern === 'grid' ? pattern.columns * pattern.rows * pattern.levels : pattern.count
  if (cloneMode !== 'copy' && cloneMode !== 'reference') throw new Error('Choose Copy or Reference Clone.')
  const objects = data.modeling?.objects ?? [], sources = objectIds.map(id => objects.find(object => object.id === id))
  if (!['world', 'local'].includes(String(space)) || !objectIds.length || new Set(objectIds).size !== objectIds.length || sources.some(object => !object || object.frozen || object.visible === false)) throw new Error('Array requires selected visible, unfrozen native objects and world/local space.')
  const selected = sources.map(object => object!), newObjects = selected.length * (count - 1)
  if (count > modelObjectArrayCountLimit(data, selected.length)) throw new Error('Array exceeds the 16 native-object production budget.')
  const effective = cloneMode === 'copy' ? selected.map(object => resolvePrimitiveReference(object, objects)) : []
  const expanded = [...objects, ...Array.from({ length: count - 1 }, () => effective).flat()]
  const bytes = measureJson({ ...data.modeling, objects: expanded }, { maxBytes: 8 * 1024 ** 2, maxNodes: 800_000 }).utf8Bytes
  if (bytes + newObjects * 1024 > 8 * 1024 ** 2) throw new Error('Array exceeds the native source byte budget.')
  const reference = space === 'local' ? modelPlacementMatrix(selected[0]) : modelScenePlacementMatrix(data).invert()
  const operations = pattern.pattern === 'grid' ? resolveModelObjectGrid(pattern, reference) : resolveModelArrayPattern(pattern, reference)
  const placements = operations.slice(1).flatMap((operation, offset) => selected.map(source => {
    const matrix = operation.clone().multiply(modelPlacementMatrix(source)), position = new Vector3(), q = new Quaternion(), s = new Vector3()
    matrix.decompose(position, q, s)
    const rebuilt = new Matrix4().compose(position, q, s)
    if (matrix.elements.some((value, i) => !Number.isFinite(value) || Math.abs(value - rebuilt.elements[i]) > 1e-8 * Math.max(1, Math.abs(value)))
      || Math.abs(s.x - s.y) + Math.abs(s.x - s.z) > 1e-8 || s.x < .001 || s.x > 1000 || position.toArray().some(value => Math.abs(value) > 1e5)) throw new Error('Array placement is outside native uniform-scale/position limits.')
    const angle = new Euler().setFromQuaternion(q, 'XYZ')
    return { index: offset + 1, sourceId: source.id, position: { x: position.x, y: position.y, z: position.z },
      rotation: pattern.pattern === 'radial' ? { x: angle.x * 180 / Math.PI, y: angle.y * 180 / Math.PI, z: angle.z * 180 / Math.PI } : { ...source.rotation }, scale: source.scale, matrix: matrix.toArray() }
  }))
  return { pattern, cloneMode, space: space as 'world' | 'local', sourceIds: [...objectIds], placements, newObjects }
}


/** Parse only the active pattern. M02 retains its independent linear/radial schema. */
function objectArrayPattern(parameters: Readonly<Record<string, unknown>>): ModelArrayPattern | ModelObjectGrid {
  if (parameters.pattern === 'grid') {
    const grid = { ...defaultModelObjectGrid, ...parameters }
    assertModelObjectGrid(grid)
    return grid
  }
  const pattern = { ...defaultModelArrayPattern, ...parameters }
  assertModelArrayPattern(pattern)
  return pattern
}
