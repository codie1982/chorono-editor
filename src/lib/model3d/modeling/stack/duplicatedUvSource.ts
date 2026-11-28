import type { PrimitiveUvSource } from '../../uv/primitiveUvChannels'
import type { UvWinding } from '../../uv/modelUvChannels'
import { uvEdgeId } from '../../uv/uvTopology'
import type { MeshSnapshot } from '../poly/meshSnapshot'
import { generatedPolyIds } from './generatedPolyIds'
import { reverseUvPackGroupWinding } from '../../uv/pack/uvPackGroups'

export interface DuplicatedEntityIds {
  readonly vertices: ReadonlyMap<string, string>
  readonly faces: ReadonlyMap<string, string>
  readonly corners: ReadonlyMap<string, string>
  readonly edges: ReadonlyMap<string, string>
}

/** Duplicate every admitted corner UV channel without a UV-coordinate flip.
 * Reflected points are independently editable. Seams/cuts, pins, authored
 * winding and pack rules/groups map by source entity ID. Reversing both face
 * loops changes a stack-match shift s to -s modulo face arity. Original metadata
 * stays intact; no new pack group links original and reversed surfaces. The
 * versioned ID namespace defaults to historical Mirror IDs; Shell supplies its
 * own namespace while sharing the same attribute conversion. */
export function duplicateReversedUvSource(source: PrimitiveUvSource, mesh: MeshSnapshot, ids: DuplicatedEntityIds, stageId: string, algorithm = 'poly-mirror-ids-v1'): PrimitiveUvSource {
  const edges = new Map(mesh.edges.map(edge => [uvEdgeId(...edge.vertices), uvEdgeId(ids.vertices.get(edge.vertices[0])!, ids.vertices.get(edge.vertices[1])!)]))
  const arity = new Map(mesh.faces.map(face => [face.id, face.corners.length]))
  return { ...source, channels: source.channels.map(channel => {
    const points = { ...channel.points }, corners = { ...channel.corners }, pointIds = generatedPolyIds(algorithm, stageId, 'p', Object.keys(points), Object.keys(points), channel.id)
    for (const [id, point] of Object.entries(channel.points)) points[pointIds.get(id)!] = [point[0], point[1]]
    for (const [id, point] of Object.entries(channel.corners)) corners[ids.corners.get(id)!] = pointIds.get(point)!
    const pins = channel.pins && { ...channel.pins }
    if (pins) for (const [id, pin] of Object.entries(channel.pins!)) pins[ids.corners.get(id)!] = { ...pin, uv: [...pin.uv] }
    const winding = channel.winding && { ...channel.winding }
    if (winding) for (const [id, sign] of Object.entries(channel.winding!)) winding[ids.faces.get(id)!] = -sign as UvWinding
    const packing = channel.packing
    const groups = packing?.groups, groupIds = generatedPolyIds(algorithm, stageId, 'group_', groups?.map(group => group.id) ?? [], groups?.map(group => group.id) ?? [], channel.id)
    const reflectedGroups = reverseUvPackGroupWinding(groups, arity)
    return { ...channel, points, corners, ...(pins && { pins }), ...(winding && { winding }),
      ...(channel.seams && { seams: [...channel.seams, ...channel.seams.map(id => edges.get(id)!)] }),
      ...(channel.cuts && { cuts: [...channel.cuts, ...channel.cuts.map(id => edges.get(id)!)] }),
      ...(packing && { packing: { ...packing,
        rules: [...packing.rules, ...packing.rules.map(rule => ({ ...rule, faces: rule.faces.map(id => ids.faces.get(id)!) }))],
        ...(groups && { groups: [...groups, ...reflectedGroups!.map(group => ({ ...group, id: groupIds.get(group.id)!,
          members: group.members.map(member => ({ ...member, faces: member.faces.map(id => ids.faces.get(id)!),
            ...(member.matches && { matches: member.matches.map(match => ({ ...match, master: ids.faces.get(match.master)!, member: ids.faces.get(match.member)! })) }) })) }))] }),
      } }),
    }
  }) }
}
