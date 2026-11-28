import type { PolyStage } from '../stack/polyStackSource'
import type { Curve3D } from './spline3dSource'
import { Curve3DSampler } from './Curve3DSampler'
import { planarProfiles, profileCapTriangles } from './planarProfiles'
import { SplineSurfaceBuilder } from './SplineSurfaceBuilder'

/** Shared M07/M08 generator: P=C+xN+yB in local metres. Open profiles yield
 * walls only; closed profiles support holes and caps. Closed paths share their
 * position seam and keep distinct UV corners; a whole-turn twist is required.
 * No implicit intersection repair or resolution increase. Input is immutable. */
export function sweepSurface(input: PolyStage, id: string, profile: unknown, path: Curve3D, steps: number, cap: boolean, tolerance: number, twist: number): PolyStage {
  const profiles = planarProfiles(profile, tolerance), sampler = new Curve3DSampler(path, tolerance)
  if (path.closed && Math.abs(twist / 360 - Math.round(twist / 360)) > 1e-8) throw new Error('Closed Sweep requires whole-turn twist for seam continuity.')
  const frames = sampler.frames(steps, undefined, twist), builder = new SplineSurfaceBuilder(id)
  const count = path.closed ? frames.length - 1 : frames.length
  if (profiles.reduce((n, p) => n + p.points.length, 0) * count > 8192) throw new Error('Sweep realization budget exceeded.')
  const role = (ring: number, p: number, point: number) => `ring${ring}:${profiles[p].id}:${profiles[p].points[point].id}`
  for (let ring = 0; ring < count; ring++) profiles.forEach((p, pi) => p.points.forEach((point, index) => {
    const f = frames[ring], q = f.point.clone().addScaledVector(f.normal, point.point.x).addScaledVector(f.binormal, point.point.y)
    builder.vertex(role(ring, pi, index), q)
  }))
  for (let ring = 0; ring < frames.length - 1; ring++) profiles.forEach((p, pi) => {
    const nextRing = (ring + 1) % count
    for (let index = 0; index < p.points.length - (p.closed ? 0 : 1); index++) {
      const next = (index + 1) % p.points.length, u = p.points[index].u, v = next ? p.points[next].u : 1
      builder.face(`wall:${ring}:${p.id}:${p.points[index].id}`, [
        { vertex: role(ring, pi, index), uv: [u, ring / steps] }, { vertex: role(ring, pi, next), uv: [v, ring / steps] },
        { vertex: role(nextRing, pi, next), uv: [v, (ring + 1) / steps] }, { vertex: role(nextRing, pi, index), uv: [u, (ring + 1) / steps] },
      ])
    }
  })
  const points = profiles.flatMap(p => p.points.map(p => p.point)), minX = Math.min(...points.map(p => p.x)), minY = Math.min(...points.map(p => p.y))
  const width = Math.max(...points.map(p => p.x)) - minX, height = Math.max(...points.map(p => p.y)) - minY
  if (cap && !path.closed) profileCapTriangles(profiles).forEach((triangle, index) => {
    for (const [ring, reverse] of [[0, true], [count - 1, false]] as const) {
      const refs = reverse ? [...triangle].reverse() : triangle
      builder.face(`cap:${ring ? 'end' : 'start'}:${index}`, refs.map(ref => ({ vertex: role(ring, ref.profile, ref.point), uv: [(profiles[ref.profile].points[ref.point].point.x - minX) / width, (profiles[ref.profile].points[ref.point].point.y - minY) / height] })))
    }
  })
  return builder.finish(input)
}
