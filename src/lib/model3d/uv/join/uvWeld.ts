import { UvCornerFans } from '../uvCornerFans'
import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvCorner, UvTopology } from '../uvTopology'
import { finishUvJoin, type UvJoinPlan } from './uvJoinPlan'
import { closeUvJoinPoints, pairedUvEdges } from './uvJoinTopology'

export type UvWeldPlacement = 'first' | 'last' | 'weighted' | 'coincident'
export type UvWeldSelection = { readonly mode: 'point' | 'edge'; readonly ids: readonly string[] }

/** Explicitly weld compatible seam endpoints or selected points. Placement
 * is relative to ordered selected handles. Weighted blends the first point
 * toward the mean of the other selected points. Coincident requires equality within UV tolerance.
 * Hard constraints take precedence and must agree. */
export function planUvWeld(source: UvTopology, selection: UvWeldSelection, placement: UvWeldPlacement, bias: number,
  pins: Readonly<Record<string, UvPin>>): UvJoinPlan {
  assertUvJoinBias(bias)
  const topology = new UvCornerFans(source)
  const edgeIds = selection.mode === 'edge' ? selection.ids : []
  const owners = selection.mode === 'edge'
    ? pairedUvEdges(source, edgeIds).flatMap(([a, b]) => [[a.from, b.to], [a.to, b.from]])
    : selectedWeldPoints(topology, selection.ids)
  const explicitOrder = new Map<string, number>()
  for (const corner of owners.flat()) if (!explicitOrder.has(corner.id)) explicitOrder.set(corner.id, explicitOrder.size)
  const candidates = owners.map(group => group.flatMap(corner => [corner, ...topology.fan(corner)]))
  const groups = coalesceUvJoinMembers(candidates)
  if (groups.every(group => group.every(corner => corner.pointId === group[0].pointId)) && !edgeIds.some(id => source.cuts.has(id)))
    throw new Error('Select independent UV points of the same source vertex.')
  const targets = groups.map(members => {
    const first = members[0].uv
    let last = members[0], sumU = 0, sumV = 0, count = 0
    const used = new Set([members[0].pointId])
    for (const corner of members) {
      if (!explicitOrder.has(corner.id)) continue
      if (explicitOrder.get(corner.id)! > (explicitOrder.get(last.id) ?? -1)) last = corner
      if (used.has(corner.pointId)) continue
      used.add(corner.pointId)
      sumU += corner.uv[0]
      sumV += corner.uv[1]
      count++
    }
    const weighted = count ? mixUvJoinPoint(first, [sumU / count, sumV / count], bias) : first
    if (placement === 'coincident' && members.some(corner => !closeUvJoinPoints(corner.uv, first)))
      throw new Error('Coincident Weld requires matching UV coordinates.')
    return { members, uv: placement === 'last' ? last.uv : placement === 'weighted' ? weighted : first }
  })
  return finishUvJoin(topology, targets, new Map(), pins, edgeIds, true, placement === 'coincident')
}

/** Group explicitly selected point handles by their backing source vertex.
 * Each group must contain at least two requested identities. */
function selectedWeldPoints(topology: UvCornerFans, ids: readonly string[]): readonly (readonly UvCorner[])[] {
  const groups = new Map<string, UvCorner[]>()
  for (const id of Array.from(new Set(ids))) {
    const owner = topology.owners.get(id)?.[0]
    if (!owner) throw new Error('A selected UV point no longer exists.')
    const list = groups.get(owner.vertexId) ?? []
    if (!groups.has(owner.vertexId)) groups.set(owner.vertexId, list)
    list.push(owner)
  }
  if (!groups.size || Array.from(groups.values()).some(group => group.length < 2))
    throw new Error('Weld needs at least two UV points per matching source vertex.')
  return Array.from(groups.values())
}

/** Combine only groups that actually share source corners. Earlier selected
 * handles retain precedence for canonical ownership. */
export function coalesceUvJoinMembers(groups: readonly (readonly UvCorner[])[]): UvCorner[][] {
  const roots = groups.map((_, index) => index)
  const root = (index: number) => {
    while (roots[index] !== index) {
      roots[index] = roots[roots[index]]
      index = roots[index]
    }
    return index
  }
  const known = new Map<string, number>()
  groups.forEach((group, index) => {
    for (const { id } of group) {
      const previous = known.get(id)
      if (previous === undefined) known.set(id, index)
      else {
        const a = root(previous), b = root(index)
        roots[Math.max(a, b)] = Math.min(a, b)
      }
    }
  })
  const merged = new Map<number, Map<string, UvCorner>>()
  groups.forEach((group, index) => {
    const id = root(index), members = merged.get(id) ?? new Map()
    if (!merged.has(id)) merged.set(id, members)
    for (const corner of group) members.set(corner.id, corner)
  })
  return Array.from(merged.values(), members => Array.from(members.values()))
}

/** Validate the normalized join setting once for both tools. */
export function assertUvJoinBias(bias: number) {
  if (!Number.isFinite(bias) || bias < 0 || bias > 1) throw new Error('UV join bias must be between 0 and 1.')
}

/** Interpolate in authored UV space, preserving exact endpoints. */
export function mixUvJoinPoint(a: UvPoint, b: UvPoint, bias: number): UvPoint {
  if (bias === 0) return a
  if (bias === 1) return b
  return [a[0] + (b[0] - a[0]) * bias, a[1] + (b[1] - a[1]) * bias]
}
