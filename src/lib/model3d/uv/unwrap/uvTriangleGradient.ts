import type { UvPosition } from '../uvProjection'

/** Area-weighted gradient of triangle hat functions in its oriented tangent
 * frame. Reject near-collinearity relative to the longest incident edge. */
export function uvTriangleGradient(a: UvPosition, b: UvPosition, c: UvPosition, faceId: string) {
  const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const [p, q, r] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const length = Math.hypot(x, y, z), second = Math.hypot(p, q, r)
  const area = Math.hypot(y * r - z * q, z * p - x * r, x * q - y * p)
  if (!(area > Math.max(length, second) ** 2 * 1e-12)) throw new Error(`Face ${faceId} has a degenerate triangle.`)
  const across = (x * p + y * q + z * r) / length, height = area / length, scale = Math.sqrt(area)
  return { dx: [-height / scale, height / scale, 0], dy: [(across - length) / scale, -across / scale, length / scale], doubleArea: area }
}
