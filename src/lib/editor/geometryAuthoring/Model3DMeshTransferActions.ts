import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene } from '../../types'
import { attachMeshObject, detachMeshElements } from '../../model3d/modeling/object-tools/transferMeshElements'
import { uid } from '../../spline/util/uid'
import { makeModel3DContentCommand } from './Model3DContentCommand'

export type MeshTransferRequest = { readonly kind: 'attach-object'; readonly sourceId: string }
  | { readonly kind: 'detach-element'; readonly faceIds: readonly string[] }

/** Publish a cross-object operation as one Model3D CAS command. Both outputs
 * or both original inputs are restored atomically by the shared Undo owner. */
export function makeModel3DMeshTransferCommand(scene: ChronoScene, layerId: string, objectId: string,
  edit: MeshTransferRequest, operation = uid('transfer')) {
  if (edit.kind === 'attach-object') {
    if (typeof edit.sourceId !== 'string' || !edit.sourceId) throw new Error('Select a mesh to attach.')
    return makeModel3DContentCommand(scene, layerId, 'Attach Mesh', data => attachMeshObject(data, objectId, edit.sourceId, operation))
  }
  if (edit.kind !== 'detach-element' || !Array.isArray(edit.faceIds) || !edit.faceIds.length || edit.faceIds.length > 8192
    || edit.faceIds.some(id => typeof id !== 'string' || !id || id.length > 160) || new Set(edit.faceIds).size !== edit.faceIds.length)
    throw new Error('Select one or more current mesh elements.')
  return makeModel3DContentCommand(scene, layerId, 'Detach Elements', data => detachMeshElements(data, objectId, edit.faceIds, operation))
}

/** Offer the same transfer command behind the normal structural scene-read gate. */
export function registerModel3DMeshTransferActions(registry: ActionRegistry): void {
  registry.register({
    id: 'model3d.transferMesh', toolName: 'transfer_model3d_mesh',
    description: 'Attach a second static native mesh as separate elements, or detach selected connected elements into a new mesh. Bakes evaluated geometry, retains transforms/UV/materials. Attach consumes the source. One Undo; requires a fresh source read.',
    parameters: { type: 'object', properties: {
      layerId: { type: 'string', description: 'Source Model3D layer ID or project 3D scene ID from the latest read.' },
      objectId: { type: 'string', description: 'Native target mesh ID.' },
      edit: { description: 'Choose Attach with a source mesh ID or Detach with logical face IDs.', anyOf: [
        { type: 'object', additionalProperties: false, properties: {
          kind: { type: 'string', enum: ['attach-object'], description: 'Bake and attach a second native mesh.' }, sourceId: { type: 'string', description: 'Second visible native mesh ID.' },
        }, required: ['kind', 'sourceId'] },
        { type: 'object', additionalProperties: false, properties: {
          kind: { type: 'string', enum: ['detach-element'], description: 'Move selected connected elements to a new native mesh.' },
          faceIds: { type: 'array', minItems: 1, maxItems: 8192, items: { type: 'string' }, description: 'Logical face IDs identifying whole selected elements.' },
        }, required: ['kind', 'faceIds'] },
      ] },
    }, required: ['layerId', 'objectId', 'edit'] },
    toCommand: (args: { layerId: string; objectId: string; edit: MeshTransferRequest }, scene) =>
      makeModel3DMeshTransferCommand(scene, args.layerId, args.objectId, args.edit),
  })
}
