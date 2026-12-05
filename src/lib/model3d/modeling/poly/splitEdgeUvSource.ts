import type { PolyStage } from '../stack/polyStackSource'
import type { MeshSnapshot } from './meshSnapshot'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import { retainPolyUvCorners } from './retainPolyUvCorners'
import { uvEdgeId } from '../../uv/uvTopology'
import { uvPackingFaces } from '../../uv/pack/uvPackingSource'

export interface EdgeSplitCorner { readonly id: string; readonly a: string; readonly b: string; readonly t: number; readonly edgeId: string; readonly vertexId?: string }

/** Transfer UVs after splitting mesh edges. Every sample identifies two source
 * corners on one face side and a dimensionless fraction t in [0,1]. Shared UV
 * endpoints share the new UV point, while chart seams keep separate points.
 * Existing pins must survive; affected packing constraints require rebinding.
 * Edge flags follow surviving split segments and child faces inherit winding.
 * The caller supplies deterministic ID scope and validates the returned UVs. */
export function splitEdgeUvSource(input: PolyStage, mesh: MeshSnapshot, samples: readonly EdgeSplitCorner[],
  intersections: ReadonlyMap<string, string | readonly string[]>, options: {
    stageId: string; namespace: string; tool: string; faceParents?: ReadonlyMap<string, string>
  }) {
  const before = input.mesh, arity = new Map(mesh.faces.map(face => [face.id, face.corners.length]))
  const sampled = new Set(samples.map(sample => sample.a))
  const changed = new Set(before.faces.filter(face => arity.get(face.id) !== face.corners.length || face.corners.some(c => sampled.has(c.halfEdgeId))).map(face => face.id))
  const edgeMap = new Map(before.edges.map(edge => {
    const cuts = intersections.get(edge.id)
    const points = [edge.vertices[0], ...(typeof cuts === 'string' ? [cuts] : cuts ?? []), edge.vertices[1]]
    return [uvEdgeId(...edge.vertices), points.slice(1).map((point, index) => uvEdgeId(points[index], point))] as const
  }))
  const valid = new Set(mesh.edges.map(edge => uvEdgeId(...edge.vertices)))
  const extended = { ...input.uv, channels: input.uv.channels.map(channel => {
    if (uvPackingFaces(channel.packing).some(id => changed.has(id))) throw new Error(`Needs Rebind: remove affected UV packing rules/groups before ${options.tool}.`)
    const role = (sample: EdgeSplitCorner) => JSON.stringify([sample.edgeId, [channel.corners[sample.a], channel.corners[sample.b]].sort(),
      ...(sample.vertexId === undefined ? [] : [sample.vertexId])])
    const ids = generatedPolyIds(options.namespace, options.stageId, 'p', samples.map(role), Object.keys(channel.points), channel.id)
    const points = { ...channel.points }, corners = { ...channel.corners }
    for (const sample of samples) {
      const a = channel.points[channel.corners[sample.a]], b = channel.points[channel.corners[sample.b]], id = ids.get(role(sample))!
      points[id] = [a[0] + (b[0] - a[0]) * sample.t, a[1] + (b[1] - a[1]) * sample.t]; corners[sample.id] = id
    }
    const winding = channel.winding && { ...channel.winding }
    if (winding) options.faceParents?.forEach((parent, child) => {
      if (winding[parent] !== undefined) winding[child] = winding[parent]
    })
    return { ...channel, points, corners, ...(winding && { winding }) }
  }) }
  const retained = retainPolyUvCorners(extended, before, mesh)
  return { ...retained, channels: retained.channels.map((channel, i) => {
    const original = input.uv.channels[i]
    const remap = (ids: readonly string[]) => Array.from(new Set(ids.flatMap(id => edgeMap.get(id) ?? []).filter(id => valid.has(id))))
    return { ...channel, ...(original.seams && { seams: remap(original.seams) }), ...(original.cuts && { cuts: remap(original.cuts) }) }
  }) }
}
