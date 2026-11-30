import earcut from 'earcut'
import polygonClipping, { type Ring } from 'polygon-clipping'
import { distToSegmentSq } from '../../geometry/segmentDistance'
import { visitTextureStrokeDabs } from './textureStrokeDabs'
import { BASE_UV_TILE, uvTileOrigin } from '../uv/uvTiles'
import { clipTexturePolygon, clipTextureRect, overlapsTextureScreen, textureTriangleBasis, textureUvFromScreen, texturePatchUv, textureScreenBounds,
  type ProjectedTextureTriangle, type ScreenPoint, type TextureSurfaceFrame, type TextureSurfacePatch, type TextureSurfaceVertex } from './textureSurfaceProjection'
import { MAX_TEXTURE_SURFACE_PATCHES, type SurfaceTextureStroke, type TextureStrokePoint, type TextureBrush } from './textureLayerSource'

const MAX_OCCLUSION_PAIRS = 1_000_000
const MAX_OCCLUDERS_PER_FACE = 512
const MAX_SURFACE_DABS = 8192
const DEPTH_EPSILON = 1e-8

export interface TextureSurfacePlan {
  readonly stroke?: SurfaceTextureStroke
  readonly outsideTiles: boolean
}

interface PreparedTriangle {
  readonly source: ProjectedTextureTriangle
  readonly ring: Ring
  depth(x: number, y: number): number
}

/** Resolve a detached viewport snapshot to visible target UV patches. The
 * clipped patch soup preserves the captured pose, camera and seam boundaries
 * across reopen. Hidden surfaces and other material assignments only contribute
 * to occlusion. No CPU scene, undo buffers or native handles enter the result. */
export function planTextureSurfaceStroke(frame: TextureSurfaceFrame, brush: TextureBrush,
  points: readonly TextureStrokePoint[], tiles: readonly number[] = [BASE_UV_TILE]): TextureSurfacePlan {
  let pairs = 0
  const draft: SurfaceTextureStroke = { ...brush, projection: 'surface', frame: [frame.width, frame.height], points, patches: [] }
  if (!brush.opacity || !brush.flow) return { outsideTiles: false }
  const dabs: TextureStrokePoint[] = []
  visitTextureStrokeDabs(draft, point => {
    if (!point[2]) return
    if (dabs.length === MAX_SURFACE_DABS) throw new Error('Surface brush has too many dabs. Use a shorter stroke.')
    dabs.push(point)
  })
  if (!dabs.length) return { outsideTiles: false }
  const accepts = (patch: TextureSurfacePatch): boolean => {
    const screen = patch.map(([, , x, y]): ScreenPoint => [x, y])
    return patchTouchesTextureBrush([screen[0], screen[1], screen[2]], dabs, brush.diameter / 2)
  }
  const triangles = frame.triangles.flatMap(source => {
    const weights = textureTriangleBasis(source.corners)
    if (!weights) return []
    const [a, b, c] = source.corners
    const ring = clipTextureRect(source.corners.map(([x, y]) => [x, y]), frame.bounds)
    if (ring.length < 3) return []
    return [{ source, ring, depth(x, y) {
      const [i, j, k] = weights(x, y)
      return i * a[2] + j * b[2] + k * c[2]
    } } satisfies PreparedTriangle]
  })
  const patches: TextureSurfacePatch[] = []
  const tileBounds = tiles.map(tile => {
    const [u, v] = uvTileOrigin(tile)
    return [u, v, u + 1, v + 1] as const
  })
  let outsideTiles = false
  for (let i = 0; i < triangles.length; i++) {
    const target = triangles[i]
    if (!target.source.target) continue
    const uv = textureUvFromScreen(target.source.corners)!
    const nearer: [Ring][] = []
    for (let j = 0; j < triangles.length; j++) {
      if (++pairs > MAX_OCCLUSION_PAIRS) throw new Error('Surface brush visibility exceeds the stroke budget. Use a shorter stroke.')
      if (i === j) continue
      const blocker = triangles[j]
      if (!overlapsTextureScreen(target.source.bounds, blocker.source.bounds)) continue
      const polygon = clipTexturePolygon(blocker.ring, ([x, y]) =>
        target.depth(x, y) - blocker.depth(x, y) + (j < i ? DEPTH_EPSILON : -DEPTH_EPSILON), mixScreenPoint)
      if (polygon.length < 3) continue
      if (nearer.length === MAX_OCCLUDERS_PER_FACE) throw new Error('Surface brush has too many overlapping faces.')
      nearer.push([polygon])
    }
    const visible = nearer.length ? polygonClipping.difference([target.ring], ...nearer) : [[target.ring]]
    for (const polygon of visible) {
      const corners: ScreenPoint[] = [], holes: number[] = []
      for (const ring of polygon) {
        if (corners.length) holes.push(corners.length)
        const first = ring[0], last = ring[ring.length - 1]
        const closed = first[0] === last[0] && first[1] === last[1]
        corners.push(...(closed ? ring.slice(0, -1) : ring))
      }
      const indices = earcut(corners.flat(), holes, 2)
      for (let k = 0; k < indices.length; k += 3) {
        const patch: TextureSurfacePatch = [uv(corners[indices[k]]), uv(corners[indices[k + 1]]), uv(corners[indices[k + 2]])]
        if (!accepts(patch)) continue
        const uvCorners = texturePatchUv(patch)
        const uvBasis = textureTriangleBasis(uvCorners, 1e-14)
        if (!uvBasis) continue
        const uvBounds = textureScreenBounds(uvCorners)
        let admittedArea = 0
        for (const bounds of tileBounds) {
          if (!overlapsTextureScreen(bounds, uvBounds)) continue
          const cut = clipTextureRect(uvCorners.map(([u, v]) => [u, v]), bounds)
          admittedArea += polygonArea(cut)
          const vertices = cut.map(([u, v]) => vertexFromUv(patch, uvBasis(u, v), u, v))
          for (let n = 1; n + 1 < vertices.length; n++) {
            const visible: TextureSurfacePatch = [vertices[0], vertices[n], vertices[n + 1]]
            if (!accepts(visible)) continue
            if (patches.length === MAX_TEXTURE_SURFACE_PATCHES) throw new Error('Surface brush has too many visible patches.')
            patches.push(visible)
          }
        }
        outsideTiles ||= admittedArea < polygonArea(uvCorners) - 1e-10
      }
    }
  }
  if (!patches.length) return { outsideTiles }
  return { outsideTiles, stroke: { ...draft, patches } }
}

/** Interpolate screen endpoints during clipping without a second projection. */
function mixScreenPoint([x, y]: ScreenPoint, [xx, yy]: ScreenPoint, t: number): ScreenPoint {
  return [x + t * (xx - x), y + t * (yy - y)]
}

/** Absolute polygon area in UV units. A shared tile edge has zero area. */
function polygonArea(points: readonly (readonly [number, number])[]): number {
  if (points.length < 3) return 0
  return Math.abs(points.reduce((sum, [u, v], index) => {
    const [x, y] = points[(index + 1) % points.length]
    return sum + u * y - v * x
  }, 0)) / 2
}

/** Reproject a tile-clipped UV vertex to the original capture frame. */
function vertexFromUv([a, b, c]: TextureSurfacePatch, [i, j, k]: readonly [number, number, number], u: number, v: number): TextureSurfaceVertex {
  const wa = i * a[4], wb = j * b[4], wc = k * c[4], w = wa + wb + wc
  return [u, v, (wa * a[2] + wb * b[2] + wc * c[2]) / w, (wa * a[3] + wb * b[3] + wc * c[3]) / w, w]
}

/** Reject patches that only intersect the path's broad-phase rectangle.
 * A circle meets a triangle if its center is inside or it reaches an edge. */
function patchTouchesTextureBrush([a, b, c]: readonly [ScreenPoint, ScreenPoint, ScreenPoint],
  dabs: readonly TextureStrokePoint[], radius: number): boolean {
  const basis = textureTriangleBasis([a, b, c])
  if (!basis) return false
  const [left, top, right, bottom] = textureScreenBounds([a, b, c])
  const radiusSq = radius * radius
  return dabs.some(([x, y]) => {
    if (x < left - radius || x > right + radius || y < top - radius || y > bottom + radius) return false
    const weights = basis(x, y)
    return weights.every(weight => weight >= 0) || distToSegmentSq(x, y, ...a, ...b).dSq < radiusSq
      || distToSegmentSq(x, y, ...b, ...c).dSq < radiusSq || distToSegmentSq(x, y, ...c, ...a).dSq < radiusSq
  })
}
