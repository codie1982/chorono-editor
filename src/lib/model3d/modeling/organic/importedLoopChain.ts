import { autoNativeWeights, captureNativeBind } from './nativeSkinBinding'
import { nativeLoopChain, type NativeChainIds, type NativeChainLoops } from './nativeLoopChain'
import type { NativeSkinSource } from './nativeSkinSource'
import type { MeshSnapshot } from '../poly/meshSnapshot'

/** Build a GLB bind-space FK branch and assign its influences only to the limb
 * reached from the elbow after cutting the shoulder ring. The wrist must lie in
 * that same limb. A non-separating shoulder or overlapping authored limb is
 * rejected. Existing glTF weights are independent and stay in the GLB. */
export function importedLoopChain(mesh: MeshSnapshot, loops: NativeChainLoops, ids: NativeChainIds, existing?: NativeSkinSource, bindMesh = mesh): NativeSkinSource {
  const source = nativeLoopChain(mesh, loops, ids, existing)
  const shoulder = loops.Shoulder!, elbow = loops.Elbow!, wrist = loops.Wrist!
  const cut = new Set(shoulder.edgeIds)
  const facesByHalf = new Map(mesh.halfEdges.map(half => [half.id, half.faceId]))
  const byEdge = new Map(mesh.edges.map(edge => [edge.id, edge.halfEdgeIds.map(id => facesByHalf.get(id)!)]))
  const neighbors = new Map(mesh.faces.map(face => [face.id, [] as string[]]))
  for (const [id, faces] of Array.from(byEdge)) if (!cut.has(id) && faces.length === 2) {
    neighbors.get(faces[0])!.push(faces[1])
    neighbors.get(faces[1])!.push(faces[0])
  }
  const pending = byEdge.get(elbow.edgeIds[0])?.slice() ?? [], visited = new Set<string>()
  while (pending.length) {
    const face = pending.pop()!
    if (visited.has(face)) continue
    visited.add(face)
    for (const neighbor of neighbors.get(face) ?? []) if (!visited.has(neighbor)) pending.push(neighbor)
  }
  if (!shoulder.edgeIds.every(id => byEdge.get(id)?.filter(face => visited.has(face)).length === 1)
      || ![...elbow.edgeIds, ...wrist.edgeIds].every(id => byEdge.get(id)?.every(face => visited.has(face))))
    throw new Error('Shoulder, elbow and wrist must bound the same connected limb.')
  const vertices = new Set(mesh.faces.filter(face => visited.has(face.id)).flatMap(face => face.corners.map(corner => corner.vertexId)))
  if (vertices.size + Object.keys(source.weights).length > 8192) throw new Error('The limb exceeds the imported Skin weight budget.')
  if (Object.keys(source.weights).some(id => vertices.has(id))) throw new Error('This limb overlaps an existing loop chain.')
  const subset = { ...mesh, vertices: mesh.vertices.filter(vertex => vertices.has(vertex.id)) }
  const weighted = autoNativeWeights(subset, { ...source, lockedBoneIds: undefined, bones: source.bones.filter(bone => ids.includes(bone.id)) })
  const result = { ...source, weights: { ...source.weights, ...weighted.weights } }
  return bindMesh === mesh ? result : captureNativeBind(bindMesh, result)
}
