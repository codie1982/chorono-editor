import type { UvPoint } from '../uv/modelUvChannels'

export type ScreenPoint = [x: number, y: number]
export type ScreenBounds = readonly [left: number, top: number, right: number, bottom: number]
export type SurfaceCorners<T> = readonly [T, T, T]
export type TextureUvTriangle = SurfaceCorners<UvPoint>

/** One corner of a visible patch. Clip W preserves perspective when
 * projecting from a linearly interpolated UV texel back onto the screen. */
export type TextureSurfaceVertex = readonly [u: number, v: number, x: number, y: number, w: number]
export type TextureSurfacePatch = SurfaceCorners<TextureSurfaceVertex>
export type ProjectedTextureVertex = readonly [x: number, y: number, depth: number, w: number, u: number, v: number]

export interface ProjectedTextureTriangle {
  readonly corners: SurfaceCorners<ProjectedTextureVertex>
  readonly bounds: ScreenBounds
  readonly target: boolean
}

/** Using a brush gesture's bounds limits snapshot geometry and occlusion work.
 * Frame and points use viewport CSS pixels with y down. */
export interface TextureSurfaceFrame {
  readonly width: number
  readonly height: number
  readonly bounds: ScreenBounds
  readonly triangles: readonly ProjectedTextureTriangle[]
}

/** Immutable bounds of nonempty points with x/y as the first two fields. */
export function textureScreenBounds(points: readonly (readonly number[])[]): ScreenBounds {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  for (const [x, y] of points) {
    left = Math.min(left, x); right = Math.max(right, x)
    top = Math.min(top, y); bottom = Math.max(bottom, y)
  }
  return [left, top, right, bottom]
}

/** Edge-only contact has no paint area. */
export function overlapsTextureScreen(a: ScreenBounds, b: ScreenBounds): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
}

/** Clip a convex polygon by one linear half-space. Values equal to zero lie
 * on the boundary. The interpolation callback preserves the vertex payload. */
export function clipTexturePolygon<T>(points: readonly T[], distance: (point: T) => number, mix: (a: T, b: T, t: number) => T): T[] {
  const result: T[] = []
  if (!points.length) return result
  let previous = points[points.length - 1], before = distance(previous)
  for (const point of points) {
    const after = distance(point)
    if (before * after < 0) result.push(mix(previous, point, before / (before - after)))
    if (after >= 0) result.push(point)
    previous = point; before = after
  }
  return result
}

/** Crop a convex polygon to axis-aligned CSS or UV bounds. */
export function clipTextureRect(points: readonly ScreenPoint[], [left, top, right, bottom]: ScreenBounds): ScreenPoint[] {
  const mix = ([x, y]: ScreenPoint, [xx, yy]: ScreenPoint, t: number): ScreenPoint => [x + (xx - x) * t, y + (yy - y) * t]
  let polygon = clipTexturePolygon(points, point => point[0] - left, mix)
  polygon = clipTexturePolygon(polygon, point => right - point[0], mix)
  polygon = clipTexturePolygon(polygon, point => point[1] - top, mix)
  return clipTexturePolygon(polygon, point => bottom - point[1], mix)
}

/** Barycentric weights in a declared two-dimensional coordinate space.
 * The epsilon is an area tolerance in that space. The caller decides
 * whether extrapolated weights are meaningful. */
export function textureTriangleBasis([a, b, c]: SurfaceCorners<readonly number[]>, epsilon = 1e-10) {
  const bx = b[0] - a[0], by = b[1] - a[1], cx = c[0] - a[0], cy = c[1] - a[1]
  const det = bx * cy - by * cx
  if (Math.abs(det) <= epsilon) return undefined
  return (x: number, y: number): readonly [number, number, number] => {
    const dx = x - a[0], dy = y - a[1]
    const wa = (dx * cy - dy * cx) / det, wb = (bx * dy - by * dx) / det
    return [1 - wa - wb, wa, wb]
  }
}

/** Project arbitrary visible screen vertices back to UV with perspective
 * correction. In orthographic view every clip W is one. */
export function textureUvFromScreen(corners: SurfaceCorners<ProjectedTextureVertex>) {
  const basis = textureTriangleBasis(corners)
  if (!basis) return undefined
  const [a, b, c] = corners
  return ([x, y]: ScreenPoint): TextureSurfaceVertex => {
    const [i, j, k] = basis(x, y)
    const aw = i / a[3], bw = j / b[3], cw = k / c[3], w = 1 / (aw + bw + cw)
    return [(a[4] * aw + b[4] * bw + c[4] * cw) * w, (a[5] * aw + b[5] * bw + c[5] * cw) * w, x, y, w]
  }
}

/** Convert a stored patch to its UV triangle and screen projection. */
export function texturePatchUv(patch: TextureSurfacePatch): SurfaceCorners<UvPoint> {
  const [a, b, c] = patch
  return [[a[0], a[1]], [b[0], b[1]], [c[0], c[1]]]
}
