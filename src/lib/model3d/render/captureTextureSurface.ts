import { BackSide, FrontSide, InstancedMesh, Matrix4, Mesh, SkinnedMesh, Vector3, Vector4,
  type Camera, type Material, type Object3D } from 'three'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'
import { clipTexturePolygon, overlapsTextureScreen, textureScreenBounds,
  type ProjectedTextureTriangle, type ProjectedTextureVertex, type ScreenBounds, type SurfaceCorners,
  type TextureSurfaceFrame } from '../texture/textureSurfaceProjection'

const MAX_CAPTURE_TRIANGLES = 100_000
const MAX_PROJECTED_TRIANGLES = 8192
type ClipVertex = Readonly<ReturnType<typeof readClipVertex>>

/** Borrow the current pose to capture front-facing draw triangles under the
 * brush bounds. Intersect near/far planes before dividing by clip W. Other
 * material slots and objects are captured for occlusion only. The snapshot
 * is detached, so upstream meshes can be edited or disposed during solving.
 * An omitted UV set captures screen geometry only, for point visibility. */
export function captureTextureSurface(root: Object3D, camera: Camera, target: Mesh, uvSet: number | undefined,
  width: number, height: number, bounds: ScreenBounds, accepts: (triangle: number, material: number) => boolean): TextureSurfaceFrame {
  const triangles: ProjectedTextureTriangle[] = []
  const viewProjection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const matrix = new Matrix4(), world = new Matrix4(), instance = new Matrix4()
  const point = new Vector3(), clip = new Vector4()
  let visited = 0
  root.traverseVisible(node => {
    if (!(node instanceof Mesh) || !camera.layers.test(node.layers)) return
    if (node instanceof SkinnedMesh) node.skeleton.update()
    const geometry = node.geometry, positions = geometry.getAttribute('position'), index = geometry.index
    if (!positions) return
    const count = index?.count ?? positions.count
    const uv = node === target && uvSet !== undefined ? geometry.getAttribute(MODEL_UV_ATTRIBUTES[uvSet]) : undefined
    const draw = geometry.drawRange
    const materials = Array.isArray(node.material) ? node.material : [node.material]
    const groups = Array.isArray(node.material) ? geometry.groups : [{ start: 0, count, materialIndex: 0 }]
    for (let n = 0; n < (node instanceof InstancedMesh ? node.count : 1); n++) {
      world.copy(node.matrixWorld)
      if (node instanceof InstancedMesh) { node.getMatrixAt(n, instance); world.multiply(instance) }
      matrix.multiplyMatrices(viewProjection, world)
      const winding = world.determinant() < 0 ? -1 : 1
      for (const group of groups) {
        const materialIndex = group.materialIndex ?? 0, material: Material | undefined = materials[materialIndex]
        if (!material?.visible || material.transparent && material.opacity === 0) continue
        const start = Math.max(draw.start, group.start), end = Math.min(count, draw.start + draw.count, group.start + group.count)
        for (let i = start; i + 2 < end; i += 3) {
          if (++visited > MAX_CAPTURE_TRIANGLES) throw new Error('Surface brush scene exceeds the triangle capture budget.')
          const isTarget = node === target && (uvSet === undefined || !!uv) && accepts(Math.floor(i / 3), materialIndex)
          const corners = [i, i + 1, i + 2].map(corner => {
            const vertex = index?.getX(corner) ?? corner
            node.getVertexPosition(vertex, point)
            clip.set(point.x, point.y, point.z, 1).applyMatrix4(matrix)
            return readClipVertex(clip, isTarget && uv ? uv.getX(vertex) : 0, isTarget && uv ? 1 - uv.getY(vertex) : 0)
          })
          const near = clipTexturePolygon(corners, vertex => vertex[2] + vertex[3], mixClipVertex)
          const visible = clipTexturePolygon(near, vertex => vertex[3] - vertex[2], mixClipVertex)
          if (visible.length < 3 || visible.some(vertex => vertex[3] <= 0)) continue
          const projected = visible.map(([x, y, z, w, u, v]): ProjectedTextureVertex =>
            [(x / w + 1) * width / 2, (1 - y / w) * height / 2, z / w, w, u, v])
          for (let p = 1; p + 1 < projected.length; p++) {
            const [a, b, c] = [projected[0], projected[p], projected[p + 1]]
            const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if (!Number.isFinite(area) || Math.abs(area) < 1e-8
              || material.side === FrontSide && area * winding > 0 || material.side === BackSide && area * winding < 0) continue
            const screen = [a, b, c] satisfies SurfaceCorners<ProjectedTextureVertex>
            const triangleBounds = textureScreenBounds(screen)
            if (!overlapsTextureScreen(bounds, triangleBounds)) continue
            if (triangles.length === MAX_PROJECTED_TRIANGLES) throw new Error('Surface brush area has too many visible triangles.')
            triangles.push({ corners: screen, bounds: triangleBounds, target: isTarget })
          }
        }
      }
    }
  })
  return { triangles, width, height, bounds }
}

/** Store interpolable clip coordinates together with the source UV corner. */
function readClipVertex(point: Vector4, u: number, v: number): [number, number, number, number, number, number] {
  return [point.x, point.y, point.z, point.w, u, v]
}

/** A camera-plane cut is linear before perspective division. */
function mixClipVertex(a: ClipVertex, b: ClipVertex, t: number): ClipVertex {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2]),
    a[3] + t * (b[3] - a[3]), a[4] + t * (b[4] - a[4]), a[5] + t * (b[5] - a[5])]
}
