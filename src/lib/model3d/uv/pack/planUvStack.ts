import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvCornerEdit } from '../uvCornerEdit'
import type { UvTopology } from '../uvTopology'
import { expectedUvWinding, uvFaceTriangles } from '../uvWinding'
import { validateUnwrappedUv } from '../validateUvLayout'
import { validateUvCoordinateEdit } from '../validateUvCoordinateEdit'
import { uvTileForPoints } from '../uvTiles'
import { sameUvPoint } from '../unwrap/uvPinTargets'
import { matchUvStack } from './matchUvStack'
import { uvPackGroupMembers, type UvPackGroup, type UvStackBake } from './uvPackGroups'
import { setUvPackGroups, uvPackPolicyForFaces, uvPackPolicyIndex, type UvPackingSource } from './uvPackingSource'
import { inspectUvStacks } from './uvStackAdmission'

export interface UvStackRequest {
  readonly topology: UvTopology
  readonly islands: readonly string[]
  readonly master: string
  readonly bake: UvStackBake
  readonly pins: Readonly<Record<string, UvPin>>
  readonly packing?: UvPackingSource
}

export interface UvStackResult extends UvCornerEdit {
  readonly group: UvPackGroup
  readonly pointCount: number
}

/** Align explicitly selected congruent islands with a master. Source point
 * ownership never changes. A hard pin or conflicting allowed tile vetoes an
 * alignment; soft pin targets follow their respective corner's correction. */
export function planUvStack({ topology, islands, master, bake, pins, packing }: UvStackRequest): UvStackResult {
  if (!islands.includes(master)) throw new Error('Choose a master among the selected UV islands.')
  const groups = packing?.groups ?? [], policies = uvPackPolicyIndex(packing)
  const { id, members } = uvPackGroupMembers(topology, groups, [master, ...islands.filter(island => island !== master)])
  const masterFaces = members[0].faces, orientations = expectedUvWinding(topology)
  const layout = masterFaces.flatMap(face => uvFaceTriangles(topology.faces.get(face)!, corner => corner.uv, orientations.get(face)))
  validateUnwrappedUv(layout)
  const tile = uvTileForPoints(layout.flatMap(triangle => triangle.uv))
  if (tile === undefined) throw new Error('Place the stack master in one tile before sharing its UVs.')

  const points: Record<string, UvPoint> = {}, corners: Record<string, UvPoint> = {}
  const pinPatch: Record<string, UvPin> = { ...pins }
  let movedPins = false
  const matched = members.slice(1).map(member => {
    const matches = matchUvStack(topology, masterFaces, member.faces)
    if (!matches) throw new Error('Stack members must have matching source topology and rigid geometry.')
    const policy = uvPackPolicyForFaces(policies, member.faces)
    if (policy.tile !== undefined && policy.tile !== tile || policy.allowed && !policy.allowed.includes(tile))
      throw new Error(`The stack master’s tile ${tile} conflicts with a member’s pack locks.`)
    const faces = new Set(member.faces), destinations = new Map<string, UvPoint>()
    for (const match of matches) {
      const a = topology.faces.get(match.master)!, b = topology.faces.get(match.member)!
      if (orientations.get(a.id) !== orientations.get(b.id)) throw new Error('Stack members must use the same UV orientation.')
      a.corners.forEach(({ uv }, index) => {
        const corner = b.corners[(index + match.shift) % b.corners.length]
        const previous = destinations.get(corner.pointId)
        if (previous && !sameUvPoint(previous, uv)) throw new Error('The match would split a shared UV point.')
        destinations.set(corner.pointId, uv)
        if (sameUvPoint(corner.uv, uv)) return
        if (topology.points.get(corner.pointId)?.some(face => !faces.has(face))) throw new Error('The match would move a shared point outside the stack member.')
        const pin = pins[corner.id]
        if (pin && pin.weight === undefined && !sameUvPoint(pin.uv, uv)) throw new Error('The match would move a hard UV pin.')
        if (pin?.weight !== undefined) {
          pinPatch[corner.id] = { ...pin, uv: [pin.uv[0] + uv[0] - corner.uv[0], pin.uv[1] + uv[1] - corner.uv[1]] }
          movedPins = true
        }
        corners[corner.id] = uv
        points[corner.pointId] = uv
      })
    }
    return { ...member, matches }
  })
  const group: UvPackGroup = { id, kind: 'stack', bake, members: [members[0], ...matched] }
  const updated = setUvPackGroups(packing, [...groups, group])
  const { statuses, allow } = inspectUvStacks(topology, updated.groups, corners)
  if (!statuses.find(item => item.id === id)?.valid) throw new Error('The stacked source corners do not align exactly.')
  validateUvCoordinateEdit(topology, corners, {}, allow)
  return { group, corners, points, packing: updated, pins: movedPins ? pinPatch : undefined, pointCount: Object.keys(points).length }
}
