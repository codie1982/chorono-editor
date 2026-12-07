import type { UvPin, UvPoint, UvWindingPatch } from './modelUvChannels'
import type { UvPackingSource } from './pack/uvPackingSource'

/** Detached UV ownership changes. Each group lists all participating corners
 * of one source vertex. The first corner keeps the canonical editing handle.
 * Closed edges stop carrying either seam intent or an explicit cut. */
export interface UvCornerJoin {
  readonly groups: readonly (readonly string[])[]
  readonly closeEdges: readonly string[]
}

/** One patch staged by a UV tool, then installed in a single draft edit. */
export interface UvCornerEdit {
  readonly corners: Readonly<Record<string, UvPoint>>
  readonly cuts?: readonly string[]
  /** Keep selected and untouched corners independent at coincident coordinates. */
  readonly detach?: 'boundary'
  readonly pins?: Readonly<Record<string, UvPin>>
  readonly join?: UvCornerJoin
  readonly winding?: UvWindingPatch
  /** Whole-point edits update existing ownership instead of splitting corners. */
  readonly points?: Readonly<Record<string, UvPoint>>
  readonly packing?: UvPackingSource
}

/** Adapter options supplement the coordinate update with topology metadata. */
export interface UvCornerWriteOptions {
  readonly detach?: boolean | UvCornerEdit['detach']
  readonly winding?: UvWindingPatch
  readonly points?: Readonly<Record<string, UvPoint>>
  readonly packing?: UvPackingSource
}

interface UvCornerPartition {
  readonly corners: string[]
  readonly uv: UvPoint
}

/** Split an existing point by authored destination without coalescing any
 * independent points. Untouched corners retain the old handle. An explicit
 * Cut detaches each moved corner; a projection detaches the patch boundary
 * while keeping coincident corners inside the patch together. */
export function partitionUvCorners(ids: readonly string[], previous: UvPoint,
  projected: Readonly<Record<string, UvPoint>>, detach: NonNullable<UvCornerWriteOptions['detach']>): readonly UvCornerPartition[] {
  const groups = new Map<string, UvCornerPartition>()
  const untouched = ids.filter(id => !Object.hasOwn(projected, id))
  const changed = ids.filter(id => Object.hasOwn(projected, id))
  for (const id of [...untouched, ...changed]) {
    const uv = projected[id] ?? previous
    const authored = Object.hasOwn(projected, id)
    const key = detach === true && authored ? id : `${detach === 'boundary' && authored ? 'projected:' : ''}${uv.join(',')}`
    const group = groups.get(key)
    if (group) group.corners.push(id)
    else groups.set(key, { corners: [id], uv })
  }
  return Array.from(groups.values())
}
