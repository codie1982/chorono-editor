import { Vector3, type Camera, type Mesh, type Object3D } from 'three'
import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import type { SkinScreenVertex } from '../modeling/organic/nativeWeightBrush'
import { textureTriangleBasis, type TextureSurfaceFrame } from '../texture/textureSurfaceProjection'
import { captureTextureSurface } from './captureTextureSurface'

interface DepthVertex extends SkinScreenVertex { readonly depth: number }

/** Project the evaluated mesh's logical vertices through the active camera,
 * then test them against the same front-facing surface capture as Texture
 * Paint. No UV value participates, so a seam cannot multiply influence. */
export function captureSkinWeightVertices(root: Object3D, mesh: Mesh, topology: MeshSnapshot, camera: Camera,
  width: number, height: number): readonly SkinScreenVertex[] {
  const point = new Vector3()
  const vertices = topology.vertices.map(({ id, position }) => {
    point.set(position.x, position.y, position.z).applyMatrix4(mesh.matrixWorld).project(camera)
    return { id, x: (point.x + 1) * width / 2, y: (1 - point.y) * height / 2, depth: point.z }
  })
  const frame = captureTextureSurface(root, camera, mesh, undefined, width, height, [0, 0, width, height], () => true)
  return visibleSkinVertices(vertices, frame)
}

/** Admit a vertex only when a front-facing target triangle meets it at its
 * projected depth and no visible triangle lies in front. Depth is normalized
 * device Z. Small tolerances cover shared edges and GPU Float32 positions.
 * The capture and pair limits bound per-viewport synchronous work. */
export function visibleSkinVertices(vertices: readonly DepthVertex[], frame: TextureSurfaceFrame): readonly SkinScreenVertex[] {
  const depthEpsilon = 1e-6
  const edgeEpsilon = 1e-6
  if (vertices.length * frame.triangles.length > 4_000_000) throw new Error('Weight Paint visibility exceeds the viewport budget.')
  const triangles = frame.triangles.map(triangle => ({ ...triangle, basis: textureTriangleBasis(triangle.corners) }))
  const visible: SkinScreenVertex[] = []
  for (const { id, x, y, depth } of vertices) {
    if (![x, y, depth].every(Number.isFinite) || x < 0 || y < 0 || x > frame.width || y > frame.height || depth < -1 || depth > 1) continue
    let target = false, occluded = false
    for (const triangle of triangles) {
      const [left, top, right, bottom] = triangle.bounds
      if (!triangle.basis || x < left - edgeEpsilon || x > right + edgeEpsilon || y < top - edgeEpsilon || y > bottom + edgeEpsilon) continue
      const [a, b, c] = triangle.basis(x, y)
      if (a < -edgeEpsilon || b < -edgeEpsilon || c < -edgeEpsilon) continue
      const [p, q, r] = triangle.corners
      const z = a * p[2] + b * q[2] + c * r[2]
      if (z < depth - depthEpsilon) { occluded = true; break }
      if (triangle.target && Math.abs(z - depth) <= depthEpsilon) target = true
    }
    if (!occluded && target) visible.push({ id, x, y })
  }
  return visible
}
