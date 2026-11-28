import type { UvPoint, UvWinding } from '../modelUvChannels'
import type { UvCorner, UvTopology } from '../uvTopology'
import type { UvOverlapAllowance } from '../validateUvLayout'
import { expectedUvWinding } from '../uvWinding'
import { sameUvPoint } from '../unwrap/uvPinTargets'
import { resolveUvPackGroup, type UvPackGroup, type UvStackBake } from './uvPackGroups'
import { validUvStackMatching } from './matchUvStack'

export interface UvStackStatus {
  readonly id: string
  readonly master: string
  readonly members: number
  readonly bake: UvStackBake
  readonly valid: boolean
}

/** Inspect authored stack groups and grant exemptions only for corresponding
 * faces of geometrically matched, exactly aligned members. Candidate corner
 * patches may be supplied before publishing a UV edit. A detached member or
 * stale correspondence loses the whole group's exemption. */
export function inspectUvStacks(topology: UvTopology, groups: readonly UvPackGroup[] = [], corners: Readonly<Record<string, UvPoint>> = {}) {
  const stacks = groups.filter(group => group.kind === 'stack')
  if (!stacks.length) return { statuses: [] as readonly UvStackStatus[], allow: undefined as UvOverlapAllowance | undefined }
  const keys = new Map<string, string>(), orientations = expectedUvWinding(topology)
  const statuses = stacks.map(group => {
    const resolved = resolveUvPackGroup(topology, group)
    const valid = !!resolved && stackAlignmentValid(topology, group, orientations, corners)
    if (valid) {
      for (const face of group.members[0].faces) keys.set(face, `${group.id}/${face}`)
      for (const member of group.members.slice(1))
        for (const match of member.matches!) keys.set(match.member, `${group.id}/${match.master}`)
    }
    return { id: group.id, master: resolved?.islands[0] ?? group.members[0].faces[0], members: group.members.length, bake: group.bake, valid }
  })
  const allow: UvOverlapAllowance = (first, second) => {
    const key = keys.get(first)
    return first !== second && key !== undefined && key === keys.get(second)
  }
  return { statuses, allow }
}

/** Check every member, rather than exempting a group based on its contour
 * or a single landmark. Winding intent remains per authored face. */
function stackAlignmentValid(topology: UvTopology, group: UvPackGroup, orientations: ReadonlyMap<string, UvWinding>,
  corners: Readonly<Record<string, UvPoint>>): boolean {
  const uv = (corner: UvCorner) => corners[corner.id] ?? corner.uv
  return group.members.slice(1).every(({ matches }) => !!matches && validUvStackMatching(topology, matches)
    && matches.every(({ master, member, shift }) => {
      const a = topology.faces.get(master)!, b = topology.faces.get(member)!
      if (orientations.get(master) !== orientations.get(member)) return false
      return a.corners.every((corner, i) => sameUvPoint(uv(corner), uv(b.corners[(i + shift) % b.corners.length])))
    }))
}
