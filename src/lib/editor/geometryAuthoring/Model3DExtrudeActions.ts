import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene } from '../../types'
import type { EditorCommand } from '../commands-keyframe'
import { appendFaceExtrude } from '../../model3d/modeling/poly/editPolyActions'
import { validateModel } from '../../model3d/source/modelDefaults'
import { uid } from '../../spline/util/uid'
import { assertModelContentPatch } from '../../model3d/animation/modelClipOwnership'

/** Shared native UI/MCP command. Prepare against one retained source layer,
 * validate before returning, and refuse a stale model at execution. Unrelated
 * layers stay current. Zero distance returns null and creates no Undo entry.
 * The caller supplies source-read authorization and dispatches the command. */
export function makeFaceExtrudeCommand(scene: ChronoScene, layerId: string, objectId: string, faceId: string,
  distanceMeters: number, operationId = uid('ext')): EditorCommand | null {
  const layer = scene.layers.find(item => item.id === layerId)
  if (!layer?.model3d || layer.type !== 'model3d' || layer.instanceOf || layer.locked) throw new Error('Select an unlocked source Model3D layer.')
  const model3d = appendFaceExtrude(layer.model3d, objectId, faceId, distanceMeters, operationId)
  if (model3d === layer.model3d) return null
  validateModel(model3d)
  const next = { ...layer, model3d }
  assertModelContentPatch(layer, next, layerId)
  return { label: 'Extrude face', execute(current) {
    if (current.layers.find(item => item.id === layerId) !== layer) throw new Error('The Extrude source changed. Read the scene again.')
    return { ...current, layers: current.layers.map(item => item.id === layerId ? next : item) }
  }, undo: current => ({ ...current, layers: current.layers.map(item => item.id === layerId ? layer : item) }) }
}

/** Publish only the first native Extrude capability. The existing MCP source
 * read/revision token gate wraps this mutator just like other geometry actions. */
export function registerModel3DExtrudeActions(registry: ActionRegistry): void {
  registry.register({ id: 'model3d.extrudeFace', toolName: 'extrude_model3d_face',
    description: 'Extrude one planar convex logical face on a native 3D object. Signed distance is object-local metres. Retains the primitive/editable base and records an M48 operation. Zero is a no-op; collision, stale target and unsupported topology fail atomically. One Undo.',
    parameters: { type: 'object', properties: {
      layerId: { type: 'string', description: 'Source Model3D layer ID from the latest scene read.' },
      objectId: { type: 'string', description: 'Native modeling object ID, scoped within the Model3D layer.' },
      faceId: { type: 'string', description: 'Logical source face ID, such as f0 on a Plane; render triangle ordinals are not accepted.' },
      distanceMeters: { type: 'number', minimum: -1000, maximum: 1000, description: 'Signed local-metre distance along the face normal. One segment, replacement cap, open Plane base.' },
    }, required: ['layerId', 'objectId', 'faceId', 'distanceMeters'] },
    toCommand: (params: { layerId: string; objectId: string; faceId: string; distanceMeters: number }, scene) =>
      makeFaceExtrudeCommand(scene, params.layerId, params.objectId, params.faceId, params.distanceMeters),
  })
}
