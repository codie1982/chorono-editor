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
  const volume = (mesh: MeshSnapshot, faces: ReadonlySet<string>, origin: { x: number; y: number; z: number }, list: typeof triangles) => {
    const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position])); let value = 0
    for (const triangle of list) if (faces.has(triangle.faceId)) {
      const [a, b, c] = triangle.corners.map(corner => { const p = positions.get(corner.vertexId)!; return { x: p.x - origin.x, y: p.y - origin.y, z: p.z - origin.z } })
      value += (a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x)) / 6
    }
    return value
  }
  for (const component of meshElements(source)) {
    if (component.some(face => openFaces.has(face))) continue
    const origin = source.vertices[0].position, faces = new Set(component)
    const original = volume(source, faces, origin, oldTriangles), outer = volume(result, faces, origin, triangles)
    const inner = volume(result, new Set(component.map(face => innerFaces.get(face)!)), origin, triangles)
    if (Math.abs(original) <= epsilon ** 3 || Math.abs(outer) <= epsilon ** 3 || Math.abs(inner) <= epsilon ** 3 || Math.sign(outer) !== Math.sign(original) || Math.sign(inner) === Math.sign(original))
      throw new Error('Shell offset collapses or inverts a closed component. Reduce thickness.')
  }
}
