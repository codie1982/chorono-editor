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

/** Append one independently editable copy of every source UV channel into an
 * accumulated output (default source). Seams/cuts, pins, winding and packing
 * metadata map by semantic IDs. Reversed loops negate winding and pack match
 * shifts; forward copies retain them. UV coordinates never flip implicitly.
 * Versioned namespaces preserve historical Mirror/Shell IDs; Array adds each
 * occurrence from the unchanged source, avoiding exponential duplication.
 * Inputs remain borrowed/immutable; the returned records own changed maps. */
export function duplicateUvSource(source: PrimitiveUvSource, mesh: MeshSnapshot, ids: DuplicatedEntityIds, stageId: string, algorithm = 'poly-mirror-ids-v1', reversed = true, into = source): PrimitiveUvSource {
  const edges = new Map(mesh.edges.map(edge => [uvEdgeId(...edge.vertices), uvEdgeId(ids.vertices.get(edge.vertices[0])!, ids.vertices.get(edge.vertices[1])!)]))
  const arity = new Map(mesh.faces.map(face => [face.id, face.corners.length]))
  return { ...into, channels: source.channels.map(channel => {
    const target = into.channels.find(value => value.id === channel.id)
    if (!target) throw new Error('Duplicated UV channel is missing from the accumulated output.')
    const points = { ...target.points }, corners = { ...target.corners }, pointIds = generatedPolyIds(algorithm, stageId, 'p', Object.keys(channel.points), Object.keys(points), channel.id)
    for (const [id, point] of Object.entries(channel.points)) points[pointIds.get(id)!] = [point[0], point[1]]
    for (const [id, point] of Object.entries(channel.corners)) corners[ids.corners.get(id)!] = pointIds.get(point)!
    const pins = channel.pins && { ...target.pins }
    if (pins) for (const [id, pin] of Object.entries(channel.pins!)) pins[ids.corners.get(id)!] = { ...pin, uv: [...pin.uv] }
    const winding = channel.winding && { ...target.winding }
    if (winding) for (const [id, sign] of Object.entries(channel.winding!)) winding[ids.faces.get(id)!] = (reversed ? -sign : sign) as UvWinding
    const packing = channel.packing
    const groups = packing?.groups, groupIds = generatedPolyIds(algorithm, stageId, 'group_', groups?.map(group => group.id) ?? [], target.packing?.groups?.map(group => group.id) ?? [], channel.id)
    const copiedGroups = reversed ? reverseUvPackGroupWinding(groups, arity) : groups
    return { ...target, points, corners, ...(pins && { pins }), ...(winding && { winding }),
      ...(channel.seams && { seams: [...target.seams!, ...channel.seams.map(id => edges.get(id)!)] }),
      ...(channel.cuts && { cuts: [...target.cuts!, ...channel.cuts.map(id => edges.get(id)!)] }),
      ...(packing && { packing: { ...target.packing!,
        rules: [...target.packing!.rules, ...packing.rules.map(rule => ({ ...rule, faces: rule.faces.map(id => ids.faces.get(id)!) }))],
        ...(groups && { groups: [...target.packing!.groups!, ...copiedGroups!.map(group => ({ ...group, id: groupIds.get(group.id)!,
          members: group.members.map(member => ({ ...member, faces: member.faces.map(id => ids.faces.get(id)!),
            ...(member.matches && { matches: member.matches.map(match => ({ ...match, master: ids.faces.get(match.master)!, member: ids.faces.get(match.member)! })) }) })) }))] }),
      } }),
    }
  }) }
}
