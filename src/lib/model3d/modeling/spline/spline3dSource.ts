import type { ModelVector } from '../../content/types'
import type { SplinePathData } from '../../../types/spline'
import { segmentControls } from '../../../spline/corners'

export interface Curve3D { readonly version: 1; readonly id: string; readonly closed: boolean; readonly segments: readonly Curve3DSegment[] }
export interface Curve3DSegment { readonly id: string; readonly controls: readonly ModelVector[] }
export const vector3 = (p: ModelVector) => ({ x: p.x, y: p.y, z: p.z })
/** Strict finite local-metre source. Each segment is line/quadratic/cubic;
 * endpoints coincide exactly with the next segment, closed endpoint included.
 * IDs are authored and stable; dense samples/frames are never serialized. */
export function assertCurve3D(value: unknown): asserts value is Curve3D {
  const curve = value as Curve3D
  if (!curve || Array.isArray(curve) || curve.version !== 1 || typeof curve.id !== 'string' || !/^[\w-]{1,64}$/.test(curve.id) || typeof curve.closed !== 'boolean'
    || Object.keys(curve).some(k => !['version', 'id', 'closed', 'segments'].includes(k))
    || !Array.isArray(curve.segments) || !curve.segments.length || curve.segments.length > 64) throw new Error('Invalid 3D spline source/budget.')
  const ids = new Set<string>()
  for (const segment of curve.segments) {
    if (!segment || Array.isArray(segment) || typeof segment.id !== 'string' || !/^[\w-]{1,64}$/.test(segment.id) || ids.has(segment.id) || Object.keys(segment).some(k => !['id', 'controls'].includes(k))
      || !Array.isArray(segment.controls) || segment.controls.length < 2 || segment.controls.length > 4
      || segment.controls.some((p: ModelVector) => !p || Object.keys(p).sort().join(',') !== 'x,y,z' || [p.x, p.y, p.z].some(v => !Number.isFinite(v) || Math.abs(v) > 1e4))) throw new Error('Invalid 3D spline segment.')
    ids.add(segment.id)
  }
  for (let i = 0; i < curve.segments.length - (curve.closed ? 0 : 1); i++) {
    const a = curve.segments[i].controls.at(-1)!, b = curve.segments[(i + 1) % curve.segments.length].controls[0]
    if (a.x !== b.x || a.y !== b.y || a.z !== b.z) throw new Error('Disconnected 3D spline segment endpoints.')
  }
}

/** Author a polyline with stable point-pair segment roles. No duplicate final
 * anchor is expected. Local metres; geometry degeneracy is checked by sampler. */
export function polyline3D(id: string, points: readonly ModelVector[], closed = false): Curve3D {
  const result: Curve3D = { version: 1, id, closed, segments: points.slice(0, closed ? points.length : -1).map((p, i) => ({ id: `s${i}`, controls: [vector3(p), vector3(points[(i + 1) % points.length])] })) }
  assertCurve3D(result); return result
}

/** Snapshot a normalized 2D contour into a native 3D curve. Preserves contour
 * and segment IDs and exact line/quadratic/cubic controls. Explicit px→m scale,
 * plane and Y-down→Y-up conversion; layer transforms/modifiers/animation are
 * not baked or linked. Caller chooses already evaluated source if desired. */
export function spline2DTo3D(data: SplinePathData, contourId: string, metresPerPixel: number, plane: 'xy' | 'xz' | 'yz' = 'xy'): Curve3D {
  if (!Number.isFinite(metresPerPixel) || metresPerPixel <= 0 || !['xy', 'xz', 'yz'].includes(plane)) throw new Error('Choose a positive explicit 2D spline unit scale and plane.')
  const contour = data.contours[contourId]
  if (!contour) throw new Error('The 2D spline contour is missing.')
  const curve: Curve3D = { version: 1, id: contourId, closed: contour.closed, segments: contour.segmentIds.map(id => ({ id, controls: segmentControls(data, id).map(p => {
    const x = p.x * metresPerPixel, y = -p.y * metresPerPixel
    return plane === 'xy' ? { x, y, z: 0 } : plane === 'xz' ? { x, y: 0, z: y } : { x: 0, y: x, z: y }
  }) })) }
  assertCurve3D(curve); return curve
}
