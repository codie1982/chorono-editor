import { validUvPoint, type UvPoint, type UvWinding } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import type { UvLayoutTriangle } from '../validateUvLayout'
import { minimumUvDoubleArea, signedUvDoubleArea } from '../validateUvLayout'
import { uvTriangleGradient } from '../unwrap/uvTriangleGradient'

export interface UvTriangleMeasures {
  readonly surfaceArea: number
  readonly uvArea: number
  readonly pixelArea: number
  readonly density?: number
  readonly anisotropy?: number
  readonly signedUvArea: number
  readonly issues: readonly UvTriangleIssue[]
}

export type UvTileMeasureIssue = 'unconfigured UDIM tile' | 'triangle crosses a UDIM boundary'
export type UvTriangleIssue = 'degenerate surface' | 'collapsed UV' | 'folded UV' | 'invalid UV' | 'nonmanifold source edge' | 'inconsistent source winding' | UvTileMeasureIssue

/** Measure the triangle in its oriented surface tangent basis. The reused
 * gradient is scaled by the square root of double area. Divide that out and
 * multiply each UV row by its texture dimension to get pixels per unit;
 * the product of the two singular values is the pixel-area multiplier. */
export function measureUvTriangle(triangle: UvLayoutTriangle, [a, b, c]: readonly [UvPosition, UvPosition, UvPosition],
  resolution: UvPoint | undefined, orientation: UvWinding, tileIssue?: UvTileMeasureIssue): UvTriangleMeasures {
  const issues: UvTriangleIssue[] = tileIssue ? [tileIssue] : []
  const [w, h] = resolution ?? [0, 0]
  const [u0, u1, u2] = triangle.uv
  const signed = signedUvDoubleArea(triangle.uv)
  const finite = triangle.uv.every(validUvPoint) && Number.isFinite(signed)
  const uvArea = finite ? Math.abs(signed) / 2 : 0
  if (!finite) issues.push('invalid UV')
  else if (Math.abs(signed) <= minimumUvDoubleArea(triangle.uv)) issues.push('collapsed UV')
  else if (signed * orientation < 0) issues.push('folded UV')
  let gradient: ReturnType<typeof uvTriangleGradient>
  try { gradient = uvTriangleGradient(a, b, c, triangle.faceId) }
  catch {
    issues.push('degenerate surface')
    return { surfaceArea: 0, uvArea, pixelArea: uvArea * w * h, signedUvArea: finite ? signed * orientation / 2 : 0, issues }
  }
  const surfaceArea = gradient.doubleArea / 2
  const pixelArea = uvArea * w * h
  const density = finite && resolution ? Math.sqrt(pixelArea / surfaceArea) : undefined
  let anisotropy: number | undefined
  if (density && !issues.includes('collapsed UV')) {
    const rootArea = Math.sqrt(gradient.doubleArea)
    const dx = gradient.dx, dy = gradient.dy
    const x = ((u1[0] - u0[0]) * dx[1] + (u2[0] - u0[0]) * dx[2]) * w / rootArea
    const y = ((u1[0] - u0[0]) * dy[1] + (u2[0] - u0[0]) * dy[2]) * w / rootArea
    const z = ((u1[1] - u0[1]) * dx[1] + (u2[1] - u0[1]) * dx[2]) * h / rootArea
    const t = ((u1[1] - u0[1]) * dy[1] + (u2[1] - u0[1]) * dy[2]) * h / rootArea
    // sigma_max of the 2×2 Jacobian. Divide its square by the absolute
    // determinant to avoid subtracting two nearly equal eigenvalues.
    const major = (Math.hypot(x + t, z - y) + Math.hypot(x - t, z + y)) / 2
    const ratio = (major / density) ** 2
    if (Number.isFinite(ratio)) anisotropy = Math.max(1, ratio)
  }
  return { surfaceArea, uvArea, pixelArea, density, anisotropy, signedUvArea: finite ? signed * orientation / 2 : 0, issues }
}
