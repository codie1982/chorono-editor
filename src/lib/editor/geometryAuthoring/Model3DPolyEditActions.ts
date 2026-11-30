import type { AIToolProperty } from '../../ai/types'
import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene } from '../../types'
import type { PolyEditRequest } from '../../model3d/modeling/poly/editPolySource'
import { appendPolyEdit } from '../../model3d/modeling/poly/editPolyActions'
import { makeModel3DContentCommand } from './Model3DContentCommand'
import { uid } from '../../spline/util/uid'

/** Shared native UI/MCP Edit Poly command over a retained source. Whole model
 * validation, exact source CAS and one Undo come from the existing content
 * command. Operation ID is allocated once, not per preview/Redo sample. Empty
 * identity results return null; invalid topology/attributes fail atomically. */
export function makePolyEditCommand(scene: ChronoScene, layerId: string, objectId: string, request: PolyEditRequest, operationId = uid('poly')) {
  return makeModel3DContentCommand(scene, layerId, `Edit Poly · ${request.kind}`, data => appendPolyEdit(data, objectId, request, operationId))
}

/** Publish finite, typed version1 operations under the same fresh scene-read
 * gate as existing Extrude. Logical IDs and local metres are explicit; the old
 * extrude_model3d_face entry point remains compatible and shares the interpreter. */
export function registerModel3DPolyEditActions(registry: ActionRegistry): void {
  const variant = (kind: PolyEditRequest['kind'], mode: PolyEditRequest['mode'], count: number, distance: boolean): AIToolProperty => ({
    type: 'object', additionalProperties: false, properties: {
      kind: { type: 'string', enum: [kind], description: 'Version1 native Edit Poly operation.' },
      mode: { type: 'string', enum: [mode], description: 'Required logical component domain for this operation.' },
      selectionIds: { type: 'array', minItems: count, maxItems: count, items: { type: 'string' }, description: kind === 'target-weld' ? 'Exactly [sourceVertexId,targetVertexId]; target ID/coordinate survive.' : 'One explicit logical face or interior-edge ID from the evaluated mesh.' },
      parameters: { type: 'object', additionalProperties: false, properties: distance ? { distance: { type: 'number', minimum: kind === 'inset-face' ? 0 : -1000, maximum: 1000, description: 'Object-local metre distance; zero is identity. Inset is inward even offset; Extrude follows the face normal.' } } : {},
        ...(distance && { required: ['distance'] }), description: distance ? 'Finite distance parameters; geometry tolerances and budgets apply.' : 'Empty record; no implicit threshold or attribute-loss policy.' },
    }, required: ['kind', 'mode', 'selectionIds', 'parameters'],
  })
  registry.register({ id: 'model3d.editPoly', toolName: 'edit_model3d_poly',
    description: 'Append a typed native 3D Edit Poly operation: single-face Extrude, even planar-face Inset, explicit Target Weld or one coplanar interior-edge Dissolve. Retains base and stable operation ID; one Undo. Weld preserves target ID/coordinate and UV seams. Dissolve refuses UV/material/custom-normal discontinuities. Protected pins/pack targets, collisions, budgets and stale source reject atomically. Requires fresh source read.',
    parameters: { type: 'object', properties: {
      layerId: { type: 'string', description: 'Unlocked source Model3D layer from the latest read.' },
      objectId: { type: 'string', description: 'Visible unfrozen native modeling object ID, scoped to the layer.' },
      edit: { description: 'One typed operation request; logical IDs, explicit component domain and parameters. Attributes remain owned by the evaluated stage.', anyOf: [variant('extrude-face', 'polygon', 1, true), variant('inset-face', 'polygon', 1, true), variant('target-weld', 'vertex', 2, false), variant('dissolve-edge', 'edge', 1, false)] },
    }, required: ['layerId', 'objectId', 'edit'] },
    toCommand: (args: { layerId: string; objectId: string; edit: PolyEditRequest }, scene) => makePolyEditCommand(scene, args.layerId, args.objectId, args.edit),
  })
}
