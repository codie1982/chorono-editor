import { copyModelLookAt } from '../../links/modelLookAt'
import { PRIMITIVE_SELECTION_INSTANCE } from '../poly/primitiveSource'
import { SHAPE_SELECTION_INSTANCE } from '../creation/nativeShapeSource'
import { assertNativeShapes, type NativeShapeObject } from '../creation/nativeShapeSource'
import type { PrimitiveObject } from '../poly/primitiveSource'
import { cloneNamedRecord } from '../../../clone/cloneNamedRecord'
import type { Model3DData } from '../../types'
import type { ModelVector } from '../../content/types'
import { resolvePrimitiveReference } from '../poly/primitiveReference'
import { MAX_PRIMITIVE_OBJECTS, assertModelingSource, newPrimitive } from '../poly/primitiveSource'
import { assertModelTextureSets } from '../../texture/modelTextureSets'
import { remapPrimitiveChannel } from '../../animation/modelPrimitiveChannels'
import { measureJson } from '../../../format/json'

export interface ModelObjectCopy { readonly sourceId: string; readonly id: string }
export type ModelObjectCloneMode = 'copy' | 'reference'

/** Independent native object Copy, retaining object-local mesh/stack/UV IDs
 * and sharing scene material/image assets. Geometry payloads, texture layers
 * and assignments are detached. Offset is scene-local metres and preserves
 * the selection arrangement. Existing source order/identity remains unchanged.
 * Native placements currently have no per-object parent hierarchy. Prepared
 * IDs are supplied once by the command and survive Redo/save/load. Source,
 * count/position/byte/texture budgets fail atomically before publication.
 * Bake target fingerprints remain attached and can report stale on the copy;
 * exposed controller-owned primitives require explicit baking first. A
 * reference clone only stores its placement and a direct link to the native
 * mesh owner. Copying a reference makes its authored mesh independent. */
export function copyModelObjects(data: Model3DData, copies: readonly ModelObjectCopy[], offset: ModelVector, mode: ModelObjectCloneMode = 'copy'): Model3DData {
  const objects = [...(data.modeling?.objects ?? []), ...(data.shapes?.objects ?? [])], used = new Set(objects.map(object => object.id))
  if (!Array.isArray(copies) || !copies.length || objects.length + copies.length > MAX_PRIMITIVE_OBJECTS
    || !offset || Object.keys(offset).sort().join(',') !== 'x,y,z' || Object.values(offset).some(value => typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e5))
    throw new Error('Copy requires native objects within the 16-object budget and a finite XYZ offset in metres.')
  const ids: Record<string, string> = Object.create(null), sources = new Map<string, PrimitiveObject | NativeShapeObject>(objects.map(object => [object.id, object]))
  for (const pair of copies) {
    if (!pair || Object.keys(pair).sort().join(',') !== 'id,sourceId' || typeof pair.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(pair.id) || used.has(pair.id) || ids[pair.sourceId]) throw new Error('Invalid or duplicate 3D copy identity.')
    const source = sources.get(pair.sourceId)
    if (!source || source.visible === false || source.frozen) throw new Error('Copy supports selected visible, unfrozen native objects.')
    if (mode === 'reference' && !('geometry' in source)) throw new Error('Reference Clone requires native mesh objects.')
    if (Object.values(data.content?.parameters ?? {}).some(parameter => remapPrimitiveChannel(parameter.target, { [source.id]: pair.id }) !== parameter.target))
      throw new Error('Copy the exposed-input object after explicitly baking its driven channels.')
    used.add(pair.id); ids[pair.sourceId] = pair.id
  }
  // Measure borrowed occurrences before allocating detached geometry payloads.
  const native = data.modeling?.objects ?? []
  const payloads = copies.map(({ sourceId, id }) => {
    const source = sources.get(sourceId)!
    if (!('geometry' in source)) return source
    if (mode === 'copy') return resolvePrimitiveReference(source, native)
    return {
      ...newPrimitive(source.geometry.kind, id),
      referenceOf: source.referenceOf ?? source.id,
      position: source.position, rotation: source.rotation, scale: source.scale,
    } satisfies PrimitiveObject
  })
  const expanded = { ...data.modeling!, objects: [...objects, ...payloads] }
  const bytes = measureJson(expanded, { maxBytes: 8 * 1024 ** 2, maxNodes: 800_000 }).utf8Bytes
  if (bytes + copies.length * 1024 > 8 * 1024 ** 2) throw new Error('Copy exceeds the native source byte budget.')
  const added = copies.map(({ sourceId, id }, index) => {
    const source = sources.get(sourceId)!
    const suffix = mode === 'reference' ? ' Reference' : ' Copy'
    const copy = cloneNamedRecord(payloads[index], id, `${source.name.slice(0, 80 - suffix.length)}${suffix}`)
    copy.position = { x: copy.position.x + offset.x, y: copy.position.y + offset.y, z: copy.position.z + offset.z }
    return copy
  })
  let result: Model3DData = { ...data, version: mode === 'reference' && data.version < 5 ? 5 : data.version,
    modeling: { ...data.modeling!, version: mode === 'reference' ? 2 : data.modeling!.version,
      objects: [...native, ...added.filter((o): o is PrimitiveObject => 'geometry' in o)] } }
  if (data.shapes) result = { ...result, shapes: { ...data.shapes, objects: [...data.shapes.objects, ...added.filter((o): o is NativeShapeObject => 'kind' in o)] } }
  if (result.shapes) assertNativeShapes(result.shapes)
  const sets = data.textureSets?.sets ?? [], reserved = new Set(sets.map(set => set.id))
  const copiedSets = mode === 'reference' ? [] : sets.flatMap(set => copies.flatMap(({ sourceId, id }) => {
    const source = sources.get(sourceId)!
    const ownerId = 'geometry' in source ? source.referenceOf ?? sourceId : sourceId
    return set.assignment.kind === 'primitive' && set.assignment.objectId === ownerId ? [{ set, id }] : []
  }))
  if (sets.length + copiedSets.length > 256) throw new Error('Copy exceeds the 256 Texture Set budget.')
  measureJson([...sets, ...copiedSets.map(({ set }) => set)], { maxBytes: 16 * 1024 ** 2, maxNodes: 1_600_000 })
  const appended = copiedSets.map(({ set, id: objectId }) => {
    let suffix = reserved.size, id = `texture_copy${suffix}`
    while (reserved.has(id)) id = `texture_copy${++suffix}`
    reserved.add(id)
    return { ...structuredClone(set), id, assignment: { ...set.assignment, objectId } }
  })
  if (appended.length) result = { ...result, textureSets: { version: 1, sets: [...sets, ...appended] } }
  assertModelingSource(result.modeling!); assertModelTextureSets(result)
  return copyModelLookAt(result, ref =>
    (ref.instanceId === PRIMITIVE_SELECTION_INSTANCE || ref.instanceId === SHAPE_SELECTION_INSTANCE) && ids[ref.nodeId]
      ? { ...ref, nodeId: ids[ref.nodeId] } : undefined)
}
