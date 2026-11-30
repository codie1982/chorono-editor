import { meshSignedVolume } from '../../poly/meshVolume'
import { meshBorderEdges, meshElements, type MeshSnapshot } from '../../poly/meshSnapshot'
import { triangulateMesh } from '../../poly/meshTriangulation'

/** Closed input components must keep their orientation in the outer shell
 * and reverse it in the inner one. Rejects collapsed/inverted inner volumes,
 * including offsets that pass through the center without intersecting the
 * outer shell. Open components rely on rim/manifold/intersection admission.
 * Volume uses translated local-metre coordinates; tolerance is epsilon³. */
export function assertShellOrientation(source: MeshSnapshot, result: MeshSnapshot, innerFaces: ReadonlyMap<string, string>, epsilon: number): void {
  const halves = new Map(source.halfEdges.map(half => [half.id, half]))
  const openFaces = new Set(meshBorderEdges(source).map(edge => halves.get(edge.halfEdgeIds[0])!.faceId))
  const oldTriangles = triangulateMesh(source), triangles = triangulateMesh(result)
  for (const component of meshElements(source)) {
    if (component.some(face => openFaces.has(face))) continue
    const faces = new Set(component)
    const original = meshSignedVolume(source, faces, oldTriangles), outer = meshSignedVolume(result, faces, triangles)
    const inner = meshSignedVolume(result, new Set(component.map(face => innerFaces.get(face)!)), triangles)
    if (Math.abs(original) <= epsilon ** 3 || Math.abs(outer) <= epsilon ** 3 || Math.abs(inner) <= epsilon ** 3 || Math.sign(outer) !== Math.sign(original) || Math.sign(inner) === Math.sign(original))
      throw new Error('Shell offset collapses or inverts a closed component. Reduce thickness.')
  }
}
