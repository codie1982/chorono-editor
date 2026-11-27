import type { UvPoint } from './modelUvChannels'

/** Detached UV ownership changes. Each group lists all participating corners
 * of one source vertex. The first corner keeps the canonical editing handle.
 * Closed edges stop carrying either seam intent or an explicit cut. */
export interface UvCornerJoin {
  readonly groups: readonly (readonly string[])[]
  readonly closeEdges: readonly string[]
}

interface UvCornerPartition {
  readonly corners: string[]
  readonly uv: UvPoint
}

/** Split an existing point by authored destination without coalescing any
 * independent points. Unchanged corners are listed first so they retain the
 * old handle. Cut can explicitly split selected corners at identical UVs. */
export function partitionUvCorners(ids: readonly string[], previous: UvPoint,
  projected: Readonly<Record<string, UvPoint>>, detach: boolean): readonly UvCornerPartition[] {
  const groups = new Map<string, UvCornerPartition>()
  const untouched = ids.filter(id => !Object.hasOwn(projected, id))
  const changed = ids.filter(id => Object.hasOwn(projected, id))
  for (const id of [...untouched, ...changed]) {
    const uv = projected[id] ?? previous
    const key = detach && Object.hasOwn(projected, id) ? id : uv.join(',')
    const group = groups.get(key)
    if (group) group.corners.push(id)
    else groups.set(key, { corners: [id], uv })
  }
  return Array.from(groups.values())
}
