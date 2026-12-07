import { rotatePointAroundPivot } from '../../../geometry/rotation2d'
import { validUvPoint, type UvPoint } from '../modelUvChannels'

export type UvPivot = 'bounds' | 'centroid' | 'origin' | UvPoint
export type UvTransformUnits = 'texels' | 'uv'
export type UvAxis = 'u' | 'v'
export type UvDragTool = 'move' | 'rotate' | 'scale'
export type UvDragAxis = UvAxis | 'both'

export interface UvAffineOptions {
  readonly pivot: UvPivot
  readonly units: UvTransformUnits
  readonly offset: UvPoint
  readonly angle: number
  readonly scale: UvPoint
}

/** Convert an atlas drag to a positive scale or a signed transform about a
 * fixed authored UV pivot. With a tile resolution, rotate in physical texels
 * so a rectangular texture keeps its proportions. A press directly on the
 * pivot uses a small diagonal UV reference for scale. */
export function uvAffineDrag(tool: UvDragTool, axis: UvDragAxis, pivot: UvPoint, start: UvPoint, end: UvPoint,
  resolution?: UvPoint): UvAffineOptions {
  const [w, h] = resolution ?? [1, 1]
  const du = (end[0] - start[0]) * w, dv = (end[1] - start[1]) * h
  const u = (start[0] - pivot[0]) * w, v = (start[1] - pivot[1]) * h
  const neutral: UvAffineOptions = { pivot, units: resolution ? 'texels' : 'uv', offset: [0, 0], angle: 0, scale: [1, 1] }
  if (tool === 'move') return { ...neutral, offset: [axis === 'v' ? 0 : du, axis === 'u' ? 0 : dv] }
  if (tool === 'rotate') {
    const towardU = (end[0] - pivot[0]) * w, towardV = (end[1] - pivot[1]) * h
    if (Math.hypot(u, v) < 1e-6 || Math.hypot(towardU, towardV) < 1e-6) return neutral
    return { ...neutral, angle: Math.atan2(u * towardV - v * towardU, u * towardU + v * towardV) * 180 / Math.PI }
  }
  const positive = (value: number) => Math.min(10000, Math.max(.0001, value))
  const ratio = (delta: number, arm: number, span: number) => positive(1 + delta / (Math.abs(arm) < 1e-6 ? .05 * span : arm))
  if (axis === 'u') return { ...neutral, scale: [ratio(du, u, w), 1] }
  if (axis === 'v') return { ...neutral, scale: [1, ratio(dv, v, h)] }
  const [ru, rv] = Math.hypot(u, v) < 1e-6 ? [.05 * w, .05 * h] : [u, v]
  const uniform = positive(1 + (ru * du + rv * dv) / (ru * ru + rv * rv))
  return { ...neutral, scale: [uniform, uniform] }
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
