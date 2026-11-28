import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import type { PrimitiveUvSource } from './primitiveUvChannels'
import type { UvPoint } from './modelUvChannels'
export const DEFAULT_PRIMITIVE_UV_ID = 'uv_default'

/** Convert existing GLB-oriented primitive corners once on authoring.
 * One point per corner preserves existing seams, including coincident points.
 * A read alone leaves the scene in its original implicit representation. */
export function meshUvSource(mesh: MeshSnapshot): PrimitiveUvSource {
  const corners: Record<string, string> = {}, points: Record<string, UvPoint> = {}
  let nextPoint = 0
  for (const face of mesh.faces) for (const corner of face.corners) {
    const id = `p${nextPoint++}`
    corners[corner.halfEdgeId] = id
    points[id] = [corner.uv[0], 1 - corner.uv[1]]
  }
  return { version: 1, channels: [{ id: DEFAULT_PRIMITIVE_UV_ID, name: 'UV0', set: 0, corners, points }] }
}

