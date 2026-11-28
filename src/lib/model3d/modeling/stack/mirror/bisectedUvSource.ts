import type { PolyStage } from '../polyStackSource'
import type { MeshSnapshot } from '../../poly/meshSnapshot'
import { generatedPolyIds } from '../generatedPolyIds'
import { retainPolyUvCorners } from '../../poly/retainPolyUvCorners'
import { uvEdgeId } from '../../../uv/uvTopology'
import { uvPackingFaces } from '../../../uv/pack/uvPackingSource'

export interface BisectCorner { readonly id: string; readonly a: string; readonly b: string; readonly t: number; readonly edgeId: string }

/** Interpolate cut corners independently on each UV face side. Existing UV
 * identities/pins survive; removed pins or changed packing targets reject.
 * Cut/seam flags follow surviving split edges, never cross geometric owners. */
export function bisectedUvSource(input: PolyStage, mesh: MeshSnapshot, samples: readonly BisectCorner[], intersections: ReadonlyMap<string, string>, stageId: string) {
  const before = input.mesh, arity = new Map(mesh.faces.map(face => [face.id, face.corners.length]))
  const sampled = new Set(samples.map(sample => sample.a))
  const changed = new Set(before.faces.filter(face => arity.get(face.id) !== face.corners.length || face.corners.some(c => sampled.has(c.halfEdgeId))).map(face => face.id))
  const edgeMap = new Map(before.edges.map(edge => [uvEdgeId(...edge.vertices), intersections.has(edge.id)
    ? edge.vertices.map(id => uvEdgeId(id, intersections.get(edge.id)!)) : [uvEdgeId(...edge.vertices)]]))
  const valid = new Set(mesh.edges.map(edge => uvEdgeId(...edge.vertices)))
  const extended = { ...input.uv, channels: input.uv.channels.map(channel => {
    if (uvPackingFaces(channel.packing).some(id => changed.has(id))) throw new Error('Needs Rebind: remove affected UV packing rules/groups before Mirror bisect.')
    const role = (sample: BisectCorner) => JSON.stringify([sample.edgeId, [channel.corners[sample.a], channel.corners[sample.b]].sort()])
    const ids = generatedPolyIds('poly-mirror-bisect-uv-v1', stageId, 'p', samples.map(role), Object.keys(channel.points), channel.id)
    const points = { ...channel.points }, corners = { ...channel.corners }
    for (const sample of samples) {
      const a = channel.points[channel.corners[sample.a]], b = channel.points[channel.corners[sample.b]], id = ids.get(role(sample))!
      points[id] = [a[0] + (b[0] - a[0]) * sample.t, a[1] + (b[1] - a[1]) * sample.t]; corners[sample.id] = id
    }
    return { ...channel, points, corners }
  }) }
  const retained = retainPolyUvCorners(extended, before, mesh)
  return { ...retained, channels: retained.channels.map((channel, i) => {
    const original = input.uv.channels[i]
    const remap = (ids: readonly string[]) => Array.from(new Set(ids.flatMap(id => edgeMap.get(id) ?? []).filter(id => valid.has(id))))
    return { ...channel, ...(original.seams && { seams: remap(original.seams) }), ...(original.cuts && { cuts: remap(original.cuts) }) }
  }) }
}
