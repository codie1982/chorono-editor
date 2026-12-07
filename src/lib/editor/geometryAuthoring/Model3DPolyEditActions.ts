import type { AIToolProperty } from '../../ai/types'
import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene } from '../../types'
import { MAX_EDGE_CONNECTIONS, MAX_EDGE_FILLET_SEGMENTS, MAX_FACE_CAP_SCALE, MIN_FACE_CAP_SCALE, type PolyEditRequest } from '../../model3d/modeling/poly/editPolySource'
import { MAX_CONNECT_EDGES } from '../../model3d/modeling/poly/edgeConnectTargets'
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
  const metres: AIToolProperty = { type: 'number', minimum: -1000, maximum: 1000, description: 'Signed object-local metres.' }
  const inset: AIToolProperty = { ...metres, minimum: 0, description: 'Inward planar offset in object-local metres.' }
  const variant = (kind: PolyEditRequest['kind'], mode: PolyEditRequest['mode'], minItems: number, maxItems: number,
    target: string, parameters: Record<string, AIToolProperty> = {}, optional: readonly string[] = []): AIToolProperty => ({
    type: 'object', additionalProperties: false, properties: {
      kind: { type: 'string', enum: [kind], description: 'Version1 native Edit Poly operation.' },
      mode: { type: 'string', enum: [mode], description: 'Required logical component domain for this operation.' },
      selectionIds: { type: 'array', minItems, maxItems, ...(kind !== 'target-weld' && { uniqueItems: true }), items: { type: 'string' }, description: target },
      parameters: { type: 'object', additionalProperties: false, properties: parameters, required: Object.keys(parameters).filter(key => !optional.includes(key)) },
    }, required: ['kind', 'mode', 'selectionIds', 'parameters'],
  })
  const boundaryExtrude = {
    distance: metres, direction: { type: 'string', enum: ['normal', 'x', 'y', 'z'], description: 'Automatic oriented normal or positive local axis.' },
  }
  const twist = { type: 'integer', minimum: -256, maximum: 256, description: 'Signed vertex steps relative to the closest oriented cyclic pairing.' }
  registry.register({ id: 'model3d.editPoly', toolName: 'edit_model3d_poly',
    description: 'Append a typed native 3D Edit Poly operation in vertex, edge, face or border mode. Retains the base and stable operation ID; one Undo. Protected UV ownership, invalid topology, collisions, budgets and stale source reject atomically. Requires a fresh source read.',
    parameters: { type: 'object', properties: {
      layerId: { type: 'string', description: 'Source Model3D layer ID or project 3D scene ID from the latest read.' },
      objectId: { type: 'string', description: 'Visible unfrozen native modeling object ID, scoped to the layer.' },
      edit: { description: 'One typed operation request; logical IDs, explicit component domain and parameters. Attributes remain owned by the evaluated stage.', anyOf: [
        variant('extrude-face', 'polygon', 1, 1, 'One planar convex face.', { distance: metres }),
        variant('inset-face', 'polygon', 1, 1, 'One planar convex face.', { distance: inset }),
        variant('target-weld', 'vertex', 2, 2, 'Ordered [sourceVertexId, targetVertexId]. The target survives.'),
        variant('dissolve-edge', 'edge', 1, 1, 'One coplanar interior edge with continuous attributes.'),
        variant('connect-edges', 'edge', 2, MAX_CONNECT_EDGES, 'Opposite edges of planar convex quads, including open strips and closed edge rings.', {
          count: { type: 'integer', minimum: 1, maximum: MAX_EDGE_CONNECTIONS, description: 'Evenly spaced cuts per quad. Defaults to one midpoint.' },
        }, ['count']),
        variant('chamfer-edges', 'edge', 1, 8192, 'Sharp interior edges with no shared vertices on a closed convex mesh.',
          { width: { ...inset, description: 'Setback along incident faces in object-local metres.' } }),
        variant('fillet-edges', 'edge', 1, 8192, 'Sharp interior edges with no shared vertices on a closed convex mesh.',
          { radius: { ...inset, description: 'Circular profile radius in local metres.' }, segments: { type: 'integer', minimum: 2, maximum: MAX_EDGE_FILLET_SEGMENTS, description: 'Number of planar bands sampling the circular fillet profile.' } }),
        variant('extrude-boundary', 'edge', 1, 8192, 'One continuous chain of open edges.', boundaryExtrude),
        variant('extrude-boundary', 'border', 3, 8192, 'All edges of one complete open loop.', boundaryExtrude),
        variant('cap-border', 'border', 3, 8192, 'All edges of one complete planar open loop.'),
        variant('bevel-face', 'polygon', 1, 1, 'One planar convex face.', { distance: metres, inset: { ...metres, description: 'Planar setback. Positive is inward.' },
          capScale: { type: 'number', minimum: MIN_FACE_CAP_SCALE, maximum: MAX_FACE_CAP_SCALE, description: 'Dimensionless uniform scale about the cap centroid. Defaults to 1.' } }, ['capScale']),
        variant('bridge', 'edge', 2, 2, 'Two disjoint open edges.', { twist: { ...twist, minimum: 0, maximum: 0 } }),
        variant('bridge', 'border', 6, 8192, 'Edges of two complete open loops with the same edge count.', { twist }),
        variant('bridge', 'polygon', 2, 2, 'Two disjoint interior faces with the same vertex count.', { twist }),
      ] },
    }, required: ['layerId', 'objectId', 'edit'] },
    toCommand: (args: { layerId: string; objectId: string; edit: PolyEditRequest }, scene) => makePolyEditCommand(scene, args.layerId, args.objectId, args.edit),
  })
}
