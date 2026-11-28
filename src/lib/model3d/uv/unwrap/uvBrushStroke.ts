import { distToSegmentSq } from '../../../geometry/segmentDistance'
import { validUvPoint, type UvPoint } from '../modelUvChannels'
import { assertUvResolution } from '../uvMetricSpace'
import { minimumUvDoubleArea, signedUvDoubleArea, type UvLayoutTriangle } from '../validateUvLayout'

export type UvBrushFalloff = 'smooth' | 'linear'
export const MAX_UV_BRUSH_SAMPLES = 4096
export const MAX_UV_BRUSH_RADIUS = 8192

/** Test a source triangle including its boundary. Either winding can be
 * picked. Collapsed triangles are excluded as they have no UV interior. */
export function uvTriangleAtPoint({ uv }: UvLayoutTriangle, point: UvPoint): boolean {
  const [a, b, c] = uv
  const signed = signedUvDoubleArea(uv), limit = minimumUvDoubleArea(uv)
  if (Math.abs(signed) <= limit) return false
  const sign = Math.sign(signed)
  return sign * signedUvDoubleArea([a, b, point]) >= -limit
    && sign * signedUvDoubleArea([b, c, point]) >= -limit
    && sign * signedUvDoubleArea([c, a, point]) >= -limit
}

/** Build compact brush support from the capsule of each ordered stroke
 * segment. Distances use actual texture texels, including on a rectangular
 * image. Every destination is evaluated at its source UV, so moving points
 * cannot repeatedly enter the brush during one preview. */
export function uvBrushFalloff(samples: readonly UvPoint[], resolution: UvPoint, radius: number,
  falloff: UvBrushFalloff): (point: UvPoint) => number {
  assertUvResolution(resolution)
  if (!samples.length || samples.length > MAX_UV_BRUSH_SAMPLES || !samples.every(validUvPoint))
    throw new Error(`Draw a UV stroke with 1–${MAX_UV_BRUSH_SAMPLES} finite samples.`)
  if (!Number.isFinite(radius) || radius < 1 || radius > MAX_UV_BRUSH_RADIUS)
    throw new Error(`Brush radius must be between 1 and ${MAX_UV_BRUSH_RADIUS} texels.`)
  if (falloff !== 'smooth' && falloff !== 'linear') throw new Error('Choose a valid UV brush falloff.')
  const [w, h] = resolution, r2 = radius * radius
  const pixels = samples.map(([u, v]): UvPoint => [u * w, v * h])
  const segments = pixels.map(([ax, ay], i) => {
    const [bx, by] = pixels[i + 1] ?? pixels[i]
    return { ax, ay, bx, by, left: Math.min(ax, bx) - radius, right: Math.max(ax, bx) + radius,
      bottom: Math.min(ay, by) - radius, top: Math.max(ay, by) + radius }
  })
  return ([u, v]) => {
    const x = u * w, y = v * h
    let nearest = r2
    for (const { ax, ay, bx, by, left, right, bottom, top } of segments) {
      if (x < left || x > right || y < bottom || y > top) continue
      nearest = Math.min(nearest, distToSegmentSq(x, y, ax, ay, bx, by).dSq)
      if (nearest === 0) return 1
    }
    const weight = 1 - Math.sqrt(nearest) / radius
    return falloff === 'linear' ? weight : weight * weight * (3 - 2 * weight)
  }
}
