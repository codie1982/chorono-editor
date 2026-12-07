import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene } from '../../types'
import type { EditorCommand } from '../commands-keyframe'
import { appendFaceExtrude } from '../../model3d/modeling/poly/editPolyActions'
import { uid } from '../../spline/util/uid'
import { makeModel3DContentCommand } from './Model3DContentCommand'

/** Shared native UI/MCP command. Prepare against one retained source layer,
 * validate before returning, and refuse a stale model at execution. Unrelated
 * layers stay current. Zero distance returns null and creates no Undo entry.
 * The caller supplies source-read authorization and dispatches the command. */
export function makeFaceExtrudeCommand(scene: ChronoScene, layerId: string, objectId: string, faceId: string,
  distanceMeters: number, operationId = uid('ext')): EditorCommand | null {
  return makeModel3DContentCommand(scene, layerId, 'Extrude face', data => appendFaceExtrude(data, objectId, faceId, distanceMeters, operationId))
}

/** Publish only the first native Extrude capability. The existing MCP source
 * read/revision token gate wraps this mutator just like other geometry actions. */
export function registerModel3DExtrudeActions(registry: ActionRegistry): void {
  registry.register({ id: 'model3d.extrudeFace', toolName: 'extrude_model3d_face',
    description: 'Extrude one planar convex logical face on a native 3D object. Signed distance is object-local metres. Retains the primitive/editable base and records an M48 operation. Zero is a no-op; collision, stale target and unsupported topology fail atomically. One Undo.',
    parameters: { type: 'object', properties: {
      layerId: { type: 'string', description: 'Source Model3D layer ID or project 3D scene ID from the latest read.' },
      objectId: { type: 'string', description: 'Native modeling object ID, scoped within the Model3D layer.' },
      faceId: { type: 'string', description: 'Logical source face ID, such as f0 on a Plane; render triangle ordinals are not accepted.' },
      distanceMeters: { type: 'number', minimum: -1000, maximum: 1000, description: 'Signed local-metre distance along the face normal. One segment, replacement cap, open Plane base.' },
    }, required: ['layerId', 'objectId', 'faceId', 'distanceMeters'] },
    toCommand: (params: { layerId: string; objectId: string; faceId: string; distanceMeters: number }, scene) =>
      makeFaceExtrudeCommand(scene, params.layerId, params.objectId, params.faceId, params.distanceMeters),
  })
}
