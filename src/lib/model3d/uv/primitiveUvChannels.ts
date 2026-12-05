import { withPolyUv } from '../modeling/poly/editPolyActions'
import { meshUvSource } from './meshUvSource'
import { assertPrimitiveUvSource } from './primitiveUvValidation'
import { hasCustomPrimitiveSegments } from '../modeling/poly/primitiveSegments'
/** The kind-only validation cache describes the default topology. */
function primitiveUvValidationTarget(object: PrimitiveObject) {
  return object.editableMesh || object.editPoly || object.modifierStack || hasCustomPrimitiveSegments(object.geometry)
    ? objectMeshSnapshot(object) : object.geometry.kind
}

export { assertPrimitiveUvSource } from './primitiveUvValidation'
import { evaluatePolyObject, objectMeshSnapshot } from '../modeling/poly/editableMesh'
import type { PrimitiveObject } from '../modeling/poly/primitiveSource'
import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import type { UvCornerJoin, UvCornerWriteOptions } from './uvCornerEdit'

import { patchPrimitiveUvSource } from './primitiveUvProjection'
export { primitiveUvProjectionFaces } from './primitiveUvProjection'

import { applyUvChannelEdit, patchUvEdges, type ModelUvChannel, type ModelUvEdit, type UvEdgeEdit, type UvPin, type UvPoint } from './modelUvChannels'

/** Explicit face-corner ownership of a native primitive UV channel. */
export interface PrimitiveUvChannel extends ModelUvChannel {
  corners: Readonly<Record<string, string>>
}

export interface PrimitiveUvSource {
  version: 1
  channels: readonly PrimitiveUvChannel[]
}

export { DEFAULT_PRIMITIVE_UV_ID } from './meshUvSource'

/** Resolve the final stage's explicit channels or the untouched generator UV0. */
export function primitiveUvSource(object: PrimitiveObject, mesh: MeshSnapshot): PrimitiveUvSource {
  return (object.editPoly || object.modifierStack) ? evaluatePolyObject(object).uv : object.uv ?? meshUvSource(mesh)
}

/** Apply and validate a fixed-topology UV command for a native primitive. */
export function editPrimitiveUv(object: PrimitiveObject, source: PrimitiveUvSource, edit: ModelUvEdit) {
  if (object.frozen) throw new Error('Select an editable primitive.')
  const { channels, selected } = applyUvChannelEdit(source.channels, edit)
  const uv = { ...source, channels }
  assertPrimitiveUvSource(uv, primitiveUvValidationTarget(object))
  return { object: withPolyUv(object, uv), selected }
}

/** Write a detached coordinate/ownership patch to one native UV channel.
 * Shared points stay linked when all their corners move together. Partial
 * coordinate changes split only affected owners. The corner patch must cover
 * every member of an explicitly joined group. Source geometry is immutable. */
export function projectPrimitiveUv(object: PrimitiveObject, source: PrimitiveUvSource, channelId: string,
  projected: Readonly<Record<string, UvPoint>>, cuts: readonly string[] = [], pins?: Readonly<Record<string, UvPin>>,
  join?: UvCornerJoin, options?: UvCornerWriteOptions): PrimitiveObject {
  if (object.frozen) throw new Error('Select an editable primitive UV channel.')
  const uv = patchPrimitiveUvSource(source, channelId, projected, cuts, pins, join, options)
  assertPrimitiveUvSource(uv, primitiveUvValidationTarget(object))
  return withPolyUv(object, uv)
}

/** Apply one seam or cut command to an editable primitive. Cut may duplicate
 * corner point ownership, while its coordinates and geometry stay fixed. */
export function editPrimitiveUvEdges(object: PrimitiveObject, source: PrimitiveUvSource, channelId: string, operation: UvEdgeEdit,
  edges: readonly string[], corners: Readonly<Record<string, UvPoint>>): PrimitiveObject {
  if (object.frozen) throw new Error('Select an editable primitive.')
  const channel = source.channels.find(item => item.id === channelId)
  if (!channel) throw new Error('The UV channel no longer exists.')
  const patched = patchUvEdges(channel, operation, edges)
  if (patched === channel) return object
  const uv = { ...source, channels: source.channels.map(item => item === channel ? patched : item) }
  if (operation === 'cut') return projectPrimitiveUv(object, uv, channelId, corners, [], undefined, undefined, { detach: true })
  assertPrimitiveUvSource(uv, primitiveUvValidationTarget(object))
  return withPolyUv(object, uv)
}
