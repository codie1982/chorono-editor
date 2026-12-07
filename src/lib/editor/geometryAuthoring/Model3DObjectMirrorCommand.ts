import type { ChronoScene } from '../../types'
import { copyMirroredModelObjects, prepareModelObjectMirror, type ModelObjectMirrorSettings } from '../../model3d/modeling/object-tools/modelObjectMirror'
import { makeModel3DContentCommand } from './Model3DContentCommand'
import { reserveCloneId } from '../../clone/reserveCloneId'

/** Prepare an atomic Object Mirror edit against the native source layer.
 * All copy IDs are assigned once and remain stable through Undo and Redo.
 * The common model-layer command rejects changed sources before publication. */
export function makeModelObjectMirrorCommand(scene: ChronoScene, layerId: string, objectIds: readonly string[], settings: ModelObjectMirrorSettings) {
  const data = scene.layers.find(layer => layer.id === layerId)?.model3d
  if (!data) throw new Error('Select a source Model3D layer.')
  const plan = prepareModelObjectMirror(data, objectIds, settings)
  const reserved = new Set([...(data.modeling?.objects ?? []), ...(data.shapes?.objects ?? [])].map(item => item.id))
  const copies = plan.placements.map(placement => ({
    ...placement, id: reserveCloneId(reserved, () => `mirror_${crypto.randomUUID().replaceAll('-', '')}`),
  }))
  const base = makeModel3DContentCommand(scene, layerId, 'Mirror 3D objects', initial => copyMirroredModelObjects(initial, copies))!
  return { ...base, result: { createdObjectIds: copies.map(copy => copy.id) } }
}
