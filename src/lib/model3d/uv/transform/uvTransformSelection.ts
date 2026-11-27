import { UvCornerFans } from '../uvCornerFans'
import type { UvPoint } from '../modelUvChannels'
import type { UvComponentMode, UvCorner, UvTopology } from '../uvTopology'

export interface UvTransformScope {
  readonly mode: UvComponentMode
  readonly ids: readonly string[]
}

export interface UvTransformPoint {
  readonly point: UvPoint
  readonly corners: readonly UvCorner[]
}

export interface UvTransformSelection {
  readonly points: readonly UvTransformPoint[]
  readonly byCorner: ReadonlyMap<string, UvTransformPoint>
  readonly faces: ReadonlySet<string>
}

/** Select actual UV corner fans. Matching coordinates across a cut remain
 * separate, and every shared owner follows the edit. Return affected faces
 * for exact winding and overlap validation. */
export function resolveUvTransformSelection(topology: UvTopology, { mode, ids }: UvTransformScope): UvTransformSelection {
  const fans = new UvCornerFans(topology)
  const points: UvTransformPoint[] = [], byCorner = new Map<string, UvTransformPoint>()
  const faceIds = new Set<string>(), requested = Array.from(new Set(ids))
  const add = (corner: UvCorner) => {
    if (byCorner.has(corner.id)) return
    const member: UvTransformPoint = { point: corner.uv, corners: fans.fan(corner) }
    points.push(member)
    for (const sample of member.corners) byCorner.set(sample.id, member)
  }
  switch (mode) {
    case 'point':
      for (const id of requested) {
        const owner = fans.owners.get(id)?.[0]
        if (!owner) throw new Error(`UV point ${id} is no longer available.`)
        add(owner)
      }
      break
    case 'edge':
      for (const id of requested) {
        const edge = topology.edges.get(id)
        if (!edge) throw new Error(`UV edge ${id} is no longer available.`)
        for (const use of edge.uses) { add(use.from); add(use.to) }
      }
      break
    case 'face':
    case 'island':
      for (const id of requested) {
        const faces = mode === 'face' ? [id] : topology.islands.get(id)
        if (!faces) throw new Error(`UV island ${id} is no longer available.`)
        for (const faceId of faces) {
          const face = topology.faces.get(faceId)
          if (!face) throw new Error(`UV face ${faceId} is no longer available.`)
          for (const corner of face.corners) add(corner)
        }
      }
      break
  }
  if (!points.length) throw new Error('Select UV components to edit.')
  for (const face of Array.from(topology.faces.values())) {
    if (face.corners.some(corner => byCorner.has(corner.id))) faceIds.add(face.id)
  }
  return { points, byCorner, faces: faceIds }
}
