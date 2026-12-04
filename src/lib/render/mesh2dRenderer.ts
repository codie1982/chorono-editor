import { getLayerValue, type OverrideMap } from '@/lib/evaluator'
import { computeMesh2DLocalBounds } from '@/lib/geometry/mesh2d'
import {
  mesh2DTextureSourceDimensions,mesh2DTextureTriangleBasis,
  resolveMesh2DTexturePlacement,
  type Mesh2DTexturePlacement,
} from '@/lib/mesh2d/Mesh2DTextureMapping'
import type { Layer } from '@/lib/types'
import type { AssetElementMap } from '@/lib/asset/visual/AssetElementMap'
import type { ParamValueMap } from '@/lib/runtime/paramResolver'
import { drawPathFill } from './paint/drawPathFill'
import type { Mesh2DGeometry, Mesh2DTextureTransform } from '@/lib/types/mesh2d'
import { buildGradient } from './buildGradient'
import { resolveRenderColor } from './materializeOverrides'

/**
 * Draws the valid triangles in one Mesh2D Canvas path.
 *
 * Geometry is layer-local composition pixels. Invalid indices and non-finite
 * triangles are skipped so malformed imported source cannot abort a frame.
 * Fill opacity/color may be driven by timeline overrides. Editor wireframe is
 * a separate post-effects overlay so it cannot leak into preview/export.
 */
export function drawMesh2DLayer(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  overrides: OverrideMap,
  texture?: CanvasImageSource,
  positions: ArrayLike<number> = layer.mesh2d?.geometry.positions ?? [],
  assets?: AssetElementMap,
  paramValues?: ParamValueMap,
): void {
  const geometry = layer.mesh2d?.geometry
  if (!geometry) return
  const triangles = collectMesh2DTriangles(geometry, positions)
  if (triangles.length === 0) return

  const fill = layer.style?.fill
  const opacity = getLayerValue(overrides, layer.id, 'style.fill.opacity', fill?.opacity ?? 100)
  const appearance = layer.mesh2d?.appearance
  if (appearance?.kind === 'texture' && texture) {
    ctx.save()
    ctx.globalAlpha *= Math.max(0, Math.min(100, opacity)) / 100
    const textured = drawTexturedTriangles(
      ctx, geometry, triangles, texture, appearance.sampling, appearance.textureTransform, geometry.textureWrap === 'repeat',
    )
    ctx.restore()
    if (textured) return
  }

  if (fill && fill.type !== 'none') {
    const bounds = computeMesh2DLocalBounds(geometry)
    if (fill.type === 'image' && bounds) {
      buildMesh2DPath(ctx, triangles)
      drawPathFill(ctx, layer, overrides, bounds, assets, paramValues)
      return
    }
    ctx.save()
    ctx.globalAlpha *= Math.max(0, Math.min(100, opacity)) / 100
    ctx.fillStyle = (fill.type === 'gradient' && bounds
      ? buildGradient(ctx, fill.gradient, bounds.width, bounds.height, bounds.x, bounds.y)
      : null) ?? resolveRenderColor(overrides, layer.id, 'style.fill.color', fill.color ?? '#3B82F6')
    buildMesh2DPath(ctx, triangles)
    ctx.fill()
    ctx.restore()
  }
}

/** Draws selected-layer topology as scale-stable editor chrome. */
export function drawMesh2DWireframe(
  ctx: CanvasRenderingContext2D,
  geometry: Mesh2DGeometry,
  displayScale = 1,
  positions: ArrayLike<number> = geometry.positions,
): void {
  const triangles = collectMesh2DTriangles(geometry, positions)
  if (triangles.length === 0) return
  const scale = Math.max(Math.abs(displayScale), 1e-6)
  ctx.save()
  ctx.filter = 'none'
  ctx.globalAlpha = 1
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'
  ctx.lineWidth = 1 / scale
  ctx.setLineDash([3 / scale, 2 / scale])
  if (geometry.topology.quadIndices?.length) {
    // Quad cells retain renderer triangles but their internal diagonal is not
    // part of the authored grid topology shown to the user.
    const hidden = new Set<string>(), edges = new Map<string, [number, number]>()
    const key = (a: number, b: number) => a < b ? `${a}:${b}` : `${b}:${a}`
    const quads = geometry.topology.quadIndices
    for (let i = 0; i < quads.length; i += 4) hidden.add(key(quads[i], quads[i + 2]))
    triangles.forEach(triangle => triangle.indices.forEach((a, i) => {
      const b = triangle.indices[(i + 1) % 3], id = key(a, b)
      if (!hidden.has(id)) edges.set(id, [a, b])
    }))
    ctx.beginPath()
    edges.forEach(([a, b]) => { ctx.moveTo(positions[a * 2], positions[a * 2 + 1]); ctx.lineTo(positions[b * 2], positions[b * 2 + 1]) })
  } else buildMesh2DPath(ctx, triangles)
  ctx.stroke()
  ctx.restore()
}

/** Draws current pin ids as scale-stable selected-layer editor chrome. */
export function drawMesh2DPins(
  ctx: CanvasRenderingContext2D,
  geometry: Mesh2DGeometry,
  pinVertexIds: readonly string[],
  displayScale = 1,
  stale = false,
  positions: ArrayLike<number> = geometry.positions,
): void {
  if (!pinVertexIds.length) return
  const selected = new Set(pinVertexIds)
  const scale = Math.max(Math.abs(displayScale), 1e-6)
  const radius = 4 / scale
  ctx.save()
  ctx.filter = 'none'
  ctx.globalAlpha = 1
  ctx.fillStyle = stale ? '#F59E0B' : '#22C55E'
  ctx.strokeStyle = '#111827'
  ctx.lineWidth = 1 / scale
  for (let index = 0; index < geometry.topology.vertexIds.length; index++) {
    if (!selected.has(geometry.topology.vertexIds[index])) continue
    const x = positions[index * 2], y = positions[index * 2 + 1]
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}

interface MeshTriangle {
  readonly indices: readonly [number, number, number]
  readonly positions: readonly [number, number, number, number, number, number]
}

/** Collects finite, non-degenerate triangles without retaining source arrays. */
function collectMesh2DTriangles(geometry: Mesh2DGeometry, positions: ArrayLike<number>): MeshTriangle[] {
  const indices = geometry.topology.triangleIndices
  const vertexCount = positions.length / 2
  if (!Number.isInteger(vertexCount)) return []
  const triangles: MeshTriangle[] = []
  for (let offset = 0; offset + 2 < indices.length; offset += 3) {
    const a = indices[offset], b = indices[offset + 1], c = indices[offset + 2]
    if (![a, b, c].every(index => Number.isSafeInteger(index) && index >= 0 && index < vertexCount)) continue
    const ax = positions[a * 2], ay = positions[a * 2 + 1]
    const bx = positions[b * 2], by = positions[b * 2 + 1]
    const cx = positions[c * 2], cy = positions[c * 2 + 1]
    if (![ax, ay, bx, by, cx, cy].every(Number.isFinite)) continue
    const signedDoubleArea = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (Math.abs(signedDoubleArea) <= 1e-12) continue
    triangles.push({ indices: [a, b, c], positions: [ax, ay, bx, by, cx, cy] })
  }
  return triangles
}

/** Builds one compound path from already validated triangles. */
function buildMesh2DPath(ctx: CanvasRenderingContext2D, triangles: readonly MeshTriangle[]): void {
  ctx.beginPath()
  triangles.forEach(triangle => {
    const [ax, ay, bx, by, cx, cy] = triangle.positions
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.lineTo(cx, cy)
    ctx.closePath()
  })
}

/** Draw a square coverage atlas in canonical mesh UV space using the same
 * triangle sampler as a base image. Positions are the displayed flat frame. */
export function drawCanonicalMeshTexture(ctx: CanvasRenderingContext2D, geometry: Mesh2DGeometry,
  positions: ArrayLike<number>, texture: CanvasImageSource, repeat = false): boolean {
  return drawTexturedTriangles(ctx, geometry, collectMesh2DTriangles(geometry, positions), texture, 'linear', undefined, repeat)
}

/**
 * Maps one image through each triangle's UV affine transform.
 *
 * Validation is completed before the first draw so an invalid UV triangle
 * cannot leave a partially textured mesh. A repeated image shares one
 * borrowed CanvasPattern across all triangles for this draw. The existing
 * inverse UV affine naturally repeats negative and positive source pixel
 * coordinates, while ordinary image and atlas draws retain clip behavior.
 * Returning false asks the caller to render the complete solid fallback.
 */
function drawTexturedTriangles(
  ctx: CanvasRenderingContext2D,
  geometry: Mesh2DGeometry,
  triangles: readonly MeshTriangle[],
  texture: CanvasImageSource,
  sampling: 'linear' | 'nearest',
  textureTransform?: Mesh2DTextureTransform,
  repeat = false,
): boolean {
  const dimensions = mesh2DTextureSourceDimensions(texture)
  if (!dimensions) return false
  let placement: Mesh2DTexturePlacement | null
  try {
    placement = resolveMesh2DTexturePlacement(geometry, dimensions.width, dimensions.height, textureTransform)
  } catch {
    return false
  }
  if (!placement) return false
  const transforms = triangles.map(triangle => triangleTextureTransform(geometry, triangle, placement))
  if (transforms.some(transform => transform === null)) return false
  const pattern = repeat ? ctx.createPattern(texture, 'repeat') : null
  if (repeat && !pattern) return false
  ctx.imageSmoothingEnabled = sampling === 'linear'
  triangles.forEach((triangle, index) => {
    const transform = transforms[index]!
    ctx.save()
    buildMesh2DPath(ctx, [triangle])
    if (!pattern) ctx.clip()
    ctx.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f)
    if (pattern) {
      // The path was built in destination coordinates before applying the
      // image affine. Canvas uses the current transform for the pattern.
      ctx.fillStyle = pattern
      ctx.fill()
    } else ctx.drawImage(texture, 0, 0)
    ctx.restore()
  })
  return true
}

function triangleTextureTransform(
  geometry: Mesh2DGeometry,
  triangle: MeshTriangle,
  placement: Mesh2DTexturePlacement,
): { a: number; b: number; c: number; d: number; e: number; f: number } | null {
  const basis=mesh2DTextureTriangleBasis(geometry,triangle.indices,placement)
  if(!basis)return null
  const [sx0,sy0,sx1,sy1,sx2,sy2]=basis.points.flatMap(p=>[p.x,p.y])
  const [dx0,dy0,dx1,dy1,dx2,dy2]=triangle.positions
  const s1x=sx1-sx0,s1y=sy1-sy0,s2x=sx2-sx0,s2y=sy2-sy0,determinant=basis.determinant
  const a = ((dx1 - dx0) * s2y - (dx2 - dx0) * s1y) / determinant
  const c = ((dx2 - dx0) * s1x - (dx1 - dx0) * s2x) / determinant
  const b = ((dy1 - dy0) * s2y - (dy2 - dy0) * s1y) / determinant
  const d = ((dy2 - dy0) * s1x - (dy1 - dy0) * s2x) / determinant
  const e = dx0 - a * sx0 - c * sy0
  const f = dy0 - b * sx0 - d * sy0
  const result = { a, b, c, d, e, f }
  return Object.values(result).every(Number.isFinite) ? result : null
}
