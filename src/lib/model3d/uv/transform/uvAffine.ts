import { rotatePointAroundPivot } from '../../../geometry/rotation2d'
import { validUvPoint, type UvPoint } from '../modelUvChannels'

export type UvPivot = 'bounds' | 'centroid' | 'origin' | UvPoint
export type UvTransformUnits = 'texels' | 'uv'
export type UvAxis = 'u' | 'v'

export interface UvAffineOptions {
  readonly pivot: UvPivot
  readonly units: UvTransformUnits
  readonly offset: UvPoint
  readonly angle: number
  readonly scale: UvPoint
}

/** Prepare a fixed pivoted scale/rotation/translation in UV or actual texel
 * units, including rectangular textures. Mirror is an explicit operation
 * around the same pivot. Positive angles turn counterclockwise in authored UV. */
export function affineUvPoint(points: readonly UvPoint[], resolution: UvPoint, options: UvAffineOptions, mirror?: UvAxis) {
  const { pivot, offset: [du, dv], angle, scale: [su, sv], units } = options
  if (![du, dv, angle, su, sv].every(Number.isFinite) || su <= 0 || sv <= 0)
    throw new Error('UV transform requires finite inputs and positive scale.')
  const [u, v] = resolveUvTransformPivot(points, pivot)
  const [w, h] = units === 'texels' ? resolution : [1, 1]
  const signU = mirror === 'u' ? -1 : 1, signV = mirror === 'v' ? -1 : 1
  return ([x, y]: UvPoint): UvPoint => {
    if (mirror) return [u + signU * (x - u), v + signV * (y - v)]
    const rotated = rotatePointAroundPivot((x - u) * w * su, (y - v) * h * sv, 0, 0, angle % 360)
    return [u + (rotated.x + du) / w, v + (rotated.y + dv) / h]
  }
}

/** Resolve a common pivot in authored UV space. Centroid is unweighted
 * across distinct selected UV point fans. Numeric pivots are U/V positions. */
export function resolveUvTransformPivot(points: readonly UvPoint[], pivot: UvPivot): UvPoint {
  if (typeof pivot !== 'string') {
    if (!validUvPoint(pivot)) throw new Error('Enter a valid U/V pivot.')
    return pivot
  }
  if (pivot === 'origin') return [0, 0]
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity, sumU = 0, sumV = 0
  for (const [u, v] of points) {
    minU = Math.min(minU, u); minV = Math.min(minV, v)
    maxU = Math.max(maxU, u); maxV = Math.max(maxV, v)
    sumU += u; sumV += v
  }
  return pivot === 'centroid' ? [sumU / points.length, sumV / points.length] : [(minU + maxU) / 2, (minV + maxV) / 2]
}
