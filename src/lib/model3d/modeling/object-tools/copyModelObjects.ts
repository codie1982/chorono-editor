import { assertNativeShapes, type NativeShapeObject } from '../creation/nativeShapeSource'
import type { PrimitiveObject } from '../poly/primitiveSource'
import { cloneNamedRecord } from '../../../clone/cloneNamedRecord'
import type { Model3DData } from '../../types'
import type { ModelVector } from '../../content/types'
import { MAX_PRIMITIVE_OBJECTS, assertModelingSource } from '../poly/primitiveSource'
import { assertModelTextureSets } from '../../texture/modelTextureSets'
import { remapPrimitiveChannel } from '../../animation/modelPrimitiveChannels'
import { measureJson } from '../../../format/json'

export interface ModelObjectCopy { readonly sourceId: string; readonly id: string }

/** Independent native object Copy, retaining object-local mesh/stack/UV IDs
 * and sharing scene material/image assets. Geometry payloads, texture layers
 * and assignments are detached. Offset is scene-local metres and preserves
 * the selection arrangement. Existing source order/identity remains unchanged.
 * Native placements currently have no per-object parent hierarchy. Prepared
 * IDs are supplied once by the command and survive Redo/save/load. Source,
 * count/position/byte/texture budgets fail atomically before publication.
 * Bake target fingerprints remain attached and can report stale on the copy;
 * exposed controller-owned primitives require explicit baking first. */
export function copyModelObjects(data: Model3DData, copies: readonly ModelObjectCopy[], offset: ModelVector): Model3DData {
  const objects = [...(data.modeling?.objects ?? []), ...(data.shapes?.objects ?? [])], used = new Set(objects.map(object => object.id))
  if (!Array.isArray(copies) || !copies.length || objects.length + copies.length > MAX_PRIMITIVE_OBJECTS
    || !offset || Object.keys(offset).sort().join(',') !== 'x,y,z' || Object.values(offset).some(value => typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e5))
    throw new Error('Copy requires native objects within the 16-object budget and a finite XYZ offset in metres.')
  const ids: Record<string, string> = Object.create(null), sources = new Map<string, PrimitiveObject | NativeShapeObject>(objects.map(object => [object.id, object]))
  for (const pair of copies) {
    if (!pair || Object.keys(pair).sort().join(',') !== 'id,sourceId' || typeof pair.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(pair.id) || used.has(pair.id) || ids[pair.sourceId]) throw new Error('Invalid or duplicate 3D copy identity.')
    const source = sources.get(pair.sourceId)
    if (!source || source.visible === false || source.frozen) throw new Error('Copy supports selected visible, unfrozen native objects.')
    if (Object.values(data.content?.parameters ?? {}).some(parameter => remapPrimitiveChannel(parameter.target, { [source.id]: pair.id }) !== parameter.target))
      throw new Error('Copy the exposed-input object after explicitly baking its driven channels.')
    used.add(pair.id); ids[pair.sourceId] = pair.id
  }
  // Measure borrowed occurrences before allocating detached geometry payloads.
  const expanded = { ...data.modeling!, objects: [...objects, ...copies.map(copy => sources.get(copy.sourceId)!)] }
  const bytes = measureJson(expanded, { maxBytes: 8 * 1024 ** 2, maxNodes: 800_000 }).utf8Bytes
  if (bytes + copies.length * 1024 > 8 * 1024 ** 2) throw new Error('Copy exceeds the native source byte budget.')
  const added = copies.map(({ sourceId, id }) => {
    const source = sources.get(sourceId)!, copy = cloneNamedRecord(source, id, `${source.name.slice(0, 75)} Copy`)
    copy.position = { x: copy.position.x + offset.x, y: copy.position.y + offset.y, z: copy.position.z + offset.z }
    return copy
  })
  let result: Model3DData = { ...data, modeling: { ...data.modeling!, objects: [...(data.modeling?.objects ?? []), ...added.filter((o): o is PrimitiveObject => 'geometry' in o)] } }
  if (data.shapes) result = { ...result, shapes: { ...data.shapes, objects: [...data.shapes.objects, ...added.filter((o): o is NativeShapeObject => 'kind' in o)] } }
  if (result.shapes) assertNativeShapes(result.shapes)
  const sets = data.textureSets?.sets ?? [], reserved = new Set(sets.map(set => set.id))
  const copiedSets = sets.filter(set => set.assignment.kind === 'primitive' && ids[set.assignment.objectId])
  if (sets.length + copiedSets.length > 256) throw new Error('Copy exceeds the 256 Texture Set budget.')
  measureJson([...sets, ...copiedSets], { maxBytes: 16 * 1024 ** 2, maxNodes: 1_600_000 })
  const appended = copiedSets.map(set => {
    let suffix = reserved.size, id = `texture_copy${suffix}`
    while (reserved.has(id)) id = `texture_copy${++suffix}`
    reserved.add(id)
    return { ...structuredClone(set), id, assignment: { ...set.assignment, objectId: ids[(set.assignment as { objectId: string }).objectId] } }
  })
  if (appended.length) result = { ...result, textureSets: { version: 1, sets: [...sets, ...appended] } }
  assertModelingSource(result.modeling!); assertModelTextureSets(result)
  return result
}
