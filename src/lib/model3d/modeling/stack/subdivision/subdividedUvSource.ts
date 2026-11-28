import type { PrimitiveUvSource } from '../../../uv/primitiveUvChannels'
import type { UvPoint } from '../../../uv/modelUvChannels'
import type { UvPackGroupMember } from '../../../uv/pack/uvPackGroups'
import { uvEdgeId } from '../../../uv/uvTopology'
import type { MeshSnapshot } from '../../poly/meshSnapshot'
import { generatedPolyIds } from '../generatedPolyIds'
import type { SubdivisionStep } from './subdivisionTopology'

/** Linear face-varying (FVAR_LINEAR_ALL) refinement for each UV0–UV3 channel.
 * Old values stay fixed, edge values average their two face-side endpoints,
 * face values average the old face. Explicit seam/cut edges never join sides;
 * otherwise only already-shared endpoint ownership joins their midpoint.
 * Geometry always shares its edge point. Pins follow old corner descendants;
 * winding, pack policies/groups and stacked corner correspondence follow child
 * faces. No UV/geometry mutation, automatic projection or packing is performed. */
export function subdividedUvSource(source: PrimitiveUvSource, mesh: MeshSnapshot, step: SubdivisionStep, stageId: string, level: number): PrimitiveUvSource {
  const halfById = new Map(mesh.halfEdges.map(half => [half.id, half]))
  const edgeById = new Map(mesh.edges.map(edge => [edge.id, edge]))
  const faceById = new Map(mesh.faces.map(face => [face.id, face]))
  const edgeSplits = new Map(mesh.edges.map(edge => [uvEdgeId(...edge.vertices), edge.vertices.map(id => uvEdgeId(id, step.edgePoints.get(edge.id)!))]))
  const children = (id: string) => step.childFaces.get(id)!
  return { ...source, channels: source.channels.map(channel => {
    const separated = new Set([...(channel.seams ?? []), ...(channel.cuts ?? [])])
    const edgeRole = (halfId: string) => {
      const half = halfById.get(halfId)!, edge = edgeById.get(half.edgeId)!
      const values = [channel.corners[half.id], channel.corners[half.nextId]].sort()
      return JSON.stringify(['edge', half.edgeId, values, separated.has(uvEdgeId(...edge.vertices)) ? half.faceId : ''])
    }
    const roles = [...mesh.halfEdges.map(half => edgeRole(half.id)), ...mesh.faces.map(face => `face:${face.id}`)]
    const ids = generatedPolyIds('poly-subdivision-uv-v1', stageId, 'p', roles, Object.keys(channel.points), `${level}:${channel.id}`)
    const points = { ...channel.points }, corners: Record<string, string> = {}
    for (const face of mesh.faces) {
      const values = face.corners.map(corner => channel.points[channel.corners[corner.halfEdgeId]])
      const center = ids.get(`face:${face.id}`)!
      points[center] = [values.reduce((sum, uv) => sum + uv[0] / values.length, 0), values.reduce((sum, uv) => sum + uv[1] / values.length, 0)]
      face.corners.forEach((corner, i) => {
        const next = (i + 1) % values.length, prev = (i + values.length - 1) % values.length
        const edge = ids.get(edgeRole(corner.halfEdgeId))!, previousEdge = ids.get(edgeRole(face.corners[prev].halfEdgeId))!
        points[edge] = [(values[i][0] + values[next][0]) / 2, (values[i][1] + values[next][1]) / 2]
        const valuesByCorner = [channel.corners[corner.halfEdgeId], edge, center, previousEdge]
        step.childCorners.get(corner.halfEdgeId)!.forEach((id, j) => { corners[id] = valuesByCorner[j] })
      })
    }
    const pins = channel.pins && Object.fromEntries(Object.entries(channel.pins).map(([id, pin]) => [step.childCorners.get(id)![0], { ...pin, uv: [...pin.uv] as UvPoint }]))
    const winding = channel.winding && Object.fromEntries(Object.entries(channel.winding).flatMap(([face, sign]) => children(face).map(id => [id, sign])))
    const packing = channel.packing
    const memberFaces = (member: UvPackGroupMember) => member.faces.flatMap(children)
    return { ...channel, points, corners, ...(pins && { pins }), ...(winding && { winding }),
      ...(channel.seams && { seams: channel.seams.flatMap(id => edgeSplits.get(id)!) }),
      ...(channel.cuts && { cuts: channel.cuts.flatMap(id => edgeSplits.get(id)!) }),
      ...(packing && { packing: { ...packing, rules: packing.rules.map(rule => ({ ...rule, faces: rule.faces.flatMap(children) })),
        ...(packing.groups && { groups: packing.groups.map(group => ({ ...group, members: group.members.map(member => ({ ...member, faces: memberFaces(member),
          ...(member.matches && { matches: member.matches.flatMap(match => {
            const count = faceById.get(match.master)!.corners.length
            if (faceById.get(match.member)!.corners.length !== count) throw new Error('Needs Rebind: Subdivision UV stack faces have different arity.')
            return children(match.master).map((master, i) => ({ master, member: children(match.member)[(i + match.shift) % count], shift: 0 }))
          }) }),
        })) })) }),
      } }),
    }
  }) }
}
