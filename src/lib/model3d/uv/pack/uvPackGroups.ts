import type { UvTopology } from '../uvTopology'
import { uvTileForPoints } from '../uvTiles'

/** Master corner j corresponds to member corner (j + shift) modulo the
 * face arity. Source polygon order is stable across UV edits. */
export interface UvStackFaceMatch {
  readonly master: string
  readonly member: string
  readonly shift: number
}

export interface UvPackGroupMember {
  readonly faces: readonly string[]
  readonly matches?: readonly UvStackFaceMatch[]
}

/** Shared UV painting uses the member coordinates. Bake can use the master
 * as its surface source, or require an unstacked layout for distinct maps. */
export type UvStackBake = 'master' | 'unique'

type UvPackGroupKind = { readonly kind: 'rigid' } | { readonly kind: 'stack'; readonly bake: UvStackBake }
export type UvPackGroup = UvPackGroupKind & {
  readonly id: string
  /** Stack master is the first member. All faces are persistent source IDs. */
  readonly members: readonly UvPackGroupMember[]
}

export interface ResolvedUvPackGroup {
  readonly group: UvPackGroup
  readonly islands: readonly string[]
}

/** Preserve stacked corner correspondence when both polygon loops reverse.
 * Master corner j becomes n-1-j, so member shift s becomes -s modulo arity.
 * Used by reflected XForm and Mirror; face/group IDs and UV coordinates are
 * unchanged here. Missing masters fail explicitly; input remains immutable. */
export function reverseUvPackGroupWinding(groups: readonly UvPackGroup[] | undefined, arity: ReadonlyMap<string, number>): readonly UvPackGroup[] | undefined {
  return groups?.map(group => ({ ...group, members: group.members.map(member => member.matches ? { ...member,
    matches: member.matches.map(match => {
      const count = arity.get(match.master)
      if (!count || count < 3) throw new Error('Needs Rebind: UV stack master is missing.')
      return { ...match, shift: (count - match.shift % count) % count }
    }) } : member) }))
}

/** Validate portable group shape and one-group ownership. Mesh validation
 * separately resolves source face identities and whole-island membership. */
export function validUvPackGroups(groups: readonly UvPackGroup[] | undefined): boolean {
  if (groups === undefined) return true
  if (!Array.isArray(groups) || groups.length > 4096) return false
  const ids = new Set<string>(), faces = new Set<string>()
  for (const group of groups as readonly UvPackGroup[]) {
    if (!group || typeof group.id !== 'string' || !/^group_[a-zA-Z0-9_]{1,48}$/.test(group.id) || ids.has(group.id)
      || !Array.isArray(group.members) || group.members.length < 2 || group.members.length > 8192) return false
    if (group.kind !== 'rigid' && !(group.kind === 'stack' && (group.bake === 'master' || group.bake === 'unique'))) return false
    ids.add(group.id)
    if (!Array.isArray(group.members[0]?.faces)) return false
    const masterFaces = new Set<string>(group.members[0].faces)
    for (let i = 0; i < group.members.length; i++) {
      const member: UvPackGroupMember = group.members[i]
      if (!member || !Array.isArray(member.faces) || !member.faces.length) return false
      for (const face of member.faces) {
        if (typeof face !== 'string' || !/^f(?:0|[1-9]\d{0,5})$/.test(face) || faces.has(face) || faces.size >= 8192) return false
        faces.add(face)
      }
      if (group.kind === 'rigid' || i === 0) {
        if (member.matches !== undefined) return false
      } else if (!validStackMatches(member, masterFaces)) return false
    }
  }
  return true
}

/** Each stack member needs a bijective source-face map onto its master. */
function validStackMatches(member: UvPackGroupMember, master: ReadonlySet<string>): boolean {
  if (!Array.isArray(member.matches) || member.matches.length !== member.faces.length || member.faces.length !== master.size) return false
  const remaining = new Set(member.faces), target = new Set(master)
  return member.matches.every(match => !!match && remaining.delete(match.member) && target.delete(match.master)
    && Number.isInteger(match.shift) && match.shift >= 0 && match.shift < 8192)
}

/** Resolve a saved group only if all its members still match whole islands.
 * A cut or weld changing membership leaves a repairable stale group. */
export function resolveUvPackGroup(topology: UvTopology, group: UvPackGroup): ResolvedUvPackGroup | undefined {
  const islands: string[] = []
  for (const { faces } of group.members) {
    const island = topology.faceIsland.get(faces[0]), all = island && topology.islands.get(island)
    if (!island || !all || all.length !== faces.length || faces.some(id => topology.faceIsland.get(id) !== island)) return undefined
    islands.push(island)
  }
  return { group, islands }
}

/** Resolve complete islands touched by atlas selection in selection order. */
export function selectedUvPackIslands(topology: UvTopology, faceIds: readonly string[]): readonly string[] {
  return Array.from(new Set(faceIds.flatMap(face => topology.faceIsland.get(face) ?? [])))
}

/** Validate whole, ungrouped islands and reserve a stable portable ID. */
export function uvPackGroupMembers(topology: UvTopology, groups: readonly UvPackGroup[], islands: readonly string[]) {
  if (new Set(islands).size < 2 || new Set(islands).size !== islands.length) throw new Error('Select at least two different UV islands.')
  const existing = new Set(groups.flatMap(group => group.members.flatMap(member => member.faces)))
  const members = islands.map(id => {
    const faces = topology.islands.get(id)
    if (!faces) throw new Error(`UV island ${id} is no longer available.`)
    if (faces.some(face => existing.has(face))) throw new Error('Dissolve the existing UV group before reusing its islands.')
    return { faces }
  })
  const reserved = new Set(groups.map(group => group.id))
  let id = `group_${islands[0]}`, suffix = 1
  while (reserved.has(id)) id = `group_${islands[0]}_${suffix++}`
  return { id, members }
}

/** A rigid group's common source image defines relative positions in pixels.
 * Mixing different images would lack a single source frame to preserve. */
export function createUvRigidGroup(topology: UvTopology, groups: readonly UvPackGroup[], islands: readonly string[]): UvPackGroup {
  const { id, members } = uvPackGroupMembers(topology, groups, islands)
  const points = members.flatMap(member => member.faces.flatMap(face => topology.faces.get(face)!.corners.map(corner => corner.uv)))
  if (uvTileForPoints(points) === undefined) throw new Error('Place the rigid group’s islands in one source tile.')
  return { id, kind: 'rigid', members }
}
