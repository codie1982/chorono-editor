import type { UvPoint, UvWinding } from '../modelUvChannels'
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


export type UvJacobian = readonly [ux: number, uy: number, vx: number, vy: number]

/** Evaluate the area-weighted UV Jacobian in square texels. Gradients and
 * vertex indices are in the same oriented triangle order. The translation
 * origin limits cancellation, and negative winding reflects the U row. */
export function uvJacobian({ indices, dx, dy }: {
  readonly indices: readonly [number, number, number]
  readonly dx: readonly number[]
  readonly dy: readonly number[]
}, points: readonly UvPoint[], origin: UvPoint, [mu, mv]: UvPoint, sign: UvWinding): UvJacobian {
  let ux = 0, uy = 0, vx = 0, vy = 0
  for (let corner = 0; corner < 3; corner++) {
    const point = points[indices[corner]]
    const u = (point[0] - origin[0]) * mu * sign, v = (point[1] - origin[1]) * mv
    ux += dx[corner] * u
    uy += dy[corner] * u
    vx += dx[corner] * v
    vy += dy[corner] * v
  }
  return [ux, uy, vx, vy]
}
