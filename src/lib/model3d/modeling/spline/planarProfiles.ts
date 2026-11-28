import earcut from 'earcut'
import { assertSimpleRing, assertSimplePolyline, ringArea, ringContacts, ringContains } from '../../../geometry/planar/contours'
import { Curve3DSampler } from './Curve3DSampler'
import { assertCurve3D, type Curve3D } from './spline3dSource'
export interface PlanarProfile { readonly id: string; readonly closed: boolean; readonly points: readonly { id: string; point: { x: number; y: number; z: number }; u: number }[]; readonly depth: number }
/** Flatten bounded XY local-metre profiles, classify even-odd nested holes,
 * orient material on the left and retain source/sample IDs. Curves must all be
 * open or closed. Touching/crossing rings and zero-length edges reject. A hole
 * is represented by separate cap triangles rather than unsupported inner loops. */
export function planarProfiles(value: unknown, tolerance: number): PlanarProfile[] {
  if (!Array.isArray(value) || !value.length || value.length > 8) throw new Error('Spline needs1–8 profile contours.')
  const ids = new Set<string>()
  const profiles = value.map(curve => {
    assertCurve3D(curve)
    if (ids.has(curve.id)) throw new Error('Profile contour IDs must be unique.')
    ids.add(curve.id)
    if (curve.segments.some(s => s.controls.some(p => Math.abs(p.z) > 1e-9))) throw new Error('Profile must lie in local XY plane (Z=0).')
    const points = new Curve3DSampler(curve, tolerance).flattened()
    if (points.some((p, i) => i && Math.hypot(p.point.x - points[i - 1].point.x, p.point.y - points[i - 1].point.y) < 1e-9)) throw new Error('Zero-length profile edge.')
    curve.closed ? assertSimpleRing(points.map(p => p.point)) : assertSimplePolyline(points.map(p => p.point))
    return { curve: curve as Curve3D, points }
  })
  if (profiles.some(p => p.curve.closed !== profiles[0].curve.closed) || profiles.reduce((n, p) => n + p.points.length, 0) > 256) throw new Error('Use all open or all closed profiles within256 sampled points.')
  return profiles.map((profile, i) => {
    let depth = 0
    if (profile.curve.closed) for (let j = 0; j < profiles.length; j++) if (i !== j) {
      if (ringContacts(profile.points.map(p => p.point), profiles[j].points.map(p => p.point))) throw new Error('Profile contours touch or cross.')
      if (ringContains(profiles[j].points.map(p => p.point), profile.points[0].point)) depth++
    }
    const points = [...profile.points]
    if (profile.curve.closed && Math.sign(ringArea(points.map(p => p.point))) !== (depth % 2 ? -1 : 1)) points.reverse()
    let length = 0
    const distances = points.map((p, i) => { if (i) length += Math.hypot(p.point.x - points[i - 1].point.x, p.point.y - points[i - 1].point.y); return length })
    if (profile.curve.closed) length += Math.hypot(points[0].point.x - points.at(-1)!.point.x, points[0].point.y - points.at(-1)!.point.y)
    return { id: profile.curve.id, closed: profile.curve.closed, depth, points: points.map((p, k) => ({ ...p, u: distances[k] / length })) }
  })
}

/** Return profile indices grouped as outward CCW cap triangles, including
 * direct child holes. Earcut is the existing installed triangulation backend. */
export function profileCapTriangles(profiles: readonly PlanarProfile[]): { profile: number; point: number }[][] {
  const output: { profile: number; point: number }[][] = []
  profiles.forEach((outer, i) => {
    if (!outer.closed || outer.depth % 2) return
    const group = [i, ...profiles.flatMap((hole, j) => hole.depth === outer.depth + 1 && ringContains(outer.points.map(p => p.point), hole.points[0].point) ? [j] : [])]
    const refs = group.flatMap(index => profiles[index].points.map((_, point) => ({ profile: index, point }))), holes: number[] = []
    let start = outer.points.length
    group.slice(1).forEach(index => { holes.push(start); start += profiles[index].points.length })
    const indices = earcut(refs.flatMap(ref => { const p = profiles[ref.profile].points[ref.point].point; return [p.x, p.y] }), holes)
    if (!indices.length) throw new Error('Profile cap triangulation failed.')
    for (let n = 0; n < indices.length; n += 3) {
      const triangle = indices.slice(n, n + 3).map(index => refs[index])
      if (ringArea(triangle.map(ref => profiles[ref.profile].points[ref.point].point)) < 0) triangle.reverse()
      output.push(triangle)
    }
  })
  return output
}
