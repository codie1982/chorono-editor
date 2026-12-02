import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene } from '../../types'
import type { AIToolProperty } from '../../ai/types'
import { editPolyModifierStack, type PolyStackEdit } from '../../model3d/modeling/stack/polyStackActions'
import { makeModel3DContentCommand } from './Model3DContentCommand'

/** Native UI/MCP stack command. Complete source/clip validation and stale
 * execution guards are shared with Extrude; successful edits form one Undo. */
export function makeModel3DStackCommand(scene: ChronoScene, layerId: string, objectId: string, edit: PolyStackEdit) {
  return makeModel3DContentCommand(scene, layerId, 'Edit modifier stack', data => editPolyModifierStack(data, objectId, edit))
}

/** Publish bounded 3D stack operations behind the existing source-read gate.
 * Settings use each strategy's strict schema; Select capture uses explicit
 * vertex IDs and records the selected stage input's topology fingerprint. */
export function registerModel3DStackActions(registry: ActionRegistry): void {
  const id = { type: 'string', description: 'Stable source layer, object or modifier ID from the current source read.' }, kind = (value: string) => ({ enum: [value], type: 'string', description: 'One atomic modifier stack operation.' })
  const variant = (properties: Record<string, AIToolProperty>, required: string[]): AIToolProperty => ({ type: 'object', additionalProperties: false, properties, required: ['kind', ...required] })
  registry.register({ id: 'model3d.modifierStack', toolName: 'edit_model3d_modifier_stack',
    description: 'Edit a native 3D object modifier stack with Edit Poly, hard vertex Select, local XForm, multi-axis Mirror, Catmull–Clark Subdivision, Shell, Bevel, Array, Spline Extrude/Lathe/Sweep Bend/Path Deform and experimental native Skin. Ordered source-to-output records retain the base. Supports add/update/select/toggle/move/remove/applyThrough/collapse. Requires a fresh scene read. One Undo; invalid reorder, budgets or bindings fail atomically.',
    parameters: { type: 'object', properties: { layerId: id, objectId: id, edit: { description: 'A typed edit of one retained-base native 3D stack.', anyOf: [
      variant({ kind: kind('add'), type: { enum: ['editPoly', 'select', 'xform', 'mirror', 'subdivision', 'shell', 'bevel', 'array', 'splineExtrude', 'sweep', 'lathe', 'bend', 'pathDeform', 'skin'], type: 'string', description: 'Installed native 3D modifier strategy.' }, id }, ['type', 'id']),
      variant({ kind: kind('update'), id, settings: { type: 'object', description: 'Changed complete vectors or Edit Poly source. XForm: translation/pivot in metres, rotation/gizmoRotation in XYZ degrees, signed XYZ scale. Mirror: offset(X), optional offsetY/Z local metres, axes unique x/y/z, bisect positive side, flipAxes keeps negative side, merge boundary-only and mergeThreshold0–1m; clipping null or explicit {inputFingerprint,vertices:{x/y/z:inputBoundaryIDs}}. Legacy offset-only retains separate X copies. Subdivision: integer levels0–4, optional renderLevels≥levels at enabled tail only; surface cage|limit (quad limit positions, mesh normals, finite creases must decay); equal levels required before bake. Render refines viewport UV/slots and texture face ownership; boundary edgeOnly|edgeAndCorner, crease 0–10 (10 infinite), explicit edgeIds plus inputFingerprint for nonempty crease targets. UV interpolation is linear face-varying. Shell: inner/outer 0–1000 local metres, mode even|normal, rim boolean and miterLimit 1–20. Bevel: width is circular rolling-ball radius 0–1000 local metres; integer segments 1–8; closed outward convex polyhedra, including simple warped quads whose triangulated facets support the input; all sharp edges; overlaps reject. Spline generators: profile array of Curve3D version1/id/closed/segments(id,controls of2–4 finite XYZ metre points); Sweep/PathDeform also path. tolerance1e-6–.1m, steps1–256; generator replaces input surface. SplineExtrude amount±1000m,cap; Lathe nonzero angle±360,steps≥3,cap; Sweep twist±3600degrees,cap. Bend: angle±360, start/endZ metres, centerX/Y/Z and rotateX/Y/Z gizmo degrees. PathDeform: same frame plus start/endZ,stretch,offset,wrap,twist,frameSteps4–256. Normals rebuild from surface; UV/material/IDs persist in deforms. Skin: settings.source NativeSkinSourcev1 with stable object-local bones(id,name,parentId,rigid restLocal/poseDelta position/rotation,displayLength,deform), bind(inputFingerprint,restFingerprint,column-major inverseBind by bone ID), normalized weights by vertexID(max4) and≤8 sparse bind-space morphs(id,name,space:bind,weight,deltas,optional local-angle driver boneId/axis/from/to). New Skin defaults to two rigid bones with rest binding; static pose only, topology/rest changes require explicit rebind, unweighted staysrest, GLB bakes current pose. Array: count1–128 includes source; pattern linear|radial; stepX/Y/Z metres, mode incremental|total; radial axis, centerX/Y/Z metres, angle total±360° and closed boolean; no merge.' } }, ['id', 'settings']),
      variant({ kind: kind('select'), id, vertexIds: { type: 'array', maxItems: 8192, uniqueItems: true, items: id, description: 'Explicit logical vertices from this Select stage input. Empty selects none.' } }, ['id', 'vertexIds']),
      variant({ kind: kind('toggle'), id, enabled: { type: 'boolean', description: 'Disabled modifiers pass geometry and mask through unchanged.' } }, ['id', 'enabled']),
      variant({ kind: kind('move'), id, direction: { type: 'integer', minimum: -1, maximum: 1, description: '-1 moves toward base, +1 toward output. Zero is rejected.' } }, ['id', 'direction']),
      variant({ kind: { type: 'string', enum: ['remove', 'applyThrough'], description: 'Remove one stage or bake the prefix through that stage.' }, id }, ['id']),
      variant({ kind: kind('collapse') }, []),
    ] } }, required: ['layerId', 'objectId', 'edit'] },
    toCommand: (params: { layerId: string; objectId: string; edit: PolyStackEdit }, scene) => makeModel3DStackCommand(scene, params.layerId, params.objectId, params.edit),
  })
}
