import type { PolyStage } from '../stack/polyStackSource'
import { planarProfiles } from './planarProfiles'
import { SplineSurfaceBuilder } from './SplineSurfaceBuilder'

/** M09 Y-axis revolution: (r cosθ,h,r sinθ). Radius is nonnegative profile X;
 * height is Y. Full turns share the position seam; UV corners remain separate.
 * Axis points share only their own authored profile role, never other heights.
 * Partial cap is explicit and currently needs open axis-ended meridian. */
export function latheSurface(input: PolyStage, id: string, profile: unknown, steps: number, angleDegrees: number, cap: boolean, tolerance: number): PolyStage {
  const profiles = planarProfiles(profile, tolerance)
  if (profiles.length !== 1) throw new Error('Lathe uses exactly one meridian profile.')
  const p = profiles[0], angle = angleDegrees * Math.PI / 180, full = Math.abs(Math.abs(angleDegrees) - 360) < 1e-8, count = full ? steps : steps + 1
  if (p.points.some(q => q.point.x < -1e-9)) throw new Error('Lathe radius X must be nonnegative.')
  if (cap && !full && (p.closed || p.points[0].point.x > 1e-9 || p.points.at(-1)!.point.x > 1e-9)) throw new Error('Partial Lathe caps need an open axis-ended meridian.')
  const builder = new SplineSurfaceBuilder(id), role = (ring: number, point: number) => `${p.points[point].point.x <= 1e-9 ? 'axis' : `ring${ring}`}:${p.points[point].id}`
  for (let ring = 0; ring < count; ring++) p.points.forEach((q, i) => { const theta = angle * ring / steps; builder.vertex(role(ring, i), { x: q.point.x * Math.cos(theta), y: q.point.y, z: q.point.x * Math.sin(theta) }) })
  for (let ring = 0; ring < steps; ring++) for (let i = 0; i < p.points.length - (p.closed ? 0 : 1); i++) {
    const j = (i + 1) % p.points.length, next = (ring + 1) % count
    const loop = [{ vertex: role(ring, i), uv: [ring / steps, p.points[i].u] as const }, { vertex: role(next, i), uv: [(ring + 1) / steps, p.points[i].u] as const },
      { vertex: role(next, j), uv: [(ring + 1) / steps, j ? p.points[j].u : 1] as const }, { vertex: role(ring, j), uv: [ring / steps, j ? p.points[j].u : 1] as const }]
    if (angle > 0) loop.reverse()
    builder.face(`lathe:${ring}:${p.points[i].id}`, loop)
  }
  const minX = Math.min(...p.points.map(q => q.point.x)), minY = Math.min(...p.points.map(q => q.point.y)), width = Math.max(...p.points.map(q => q.point.x)) - minX, height = Math.max(...p.points.map(q => q.point.y)) - minY
  if (cap && !full) for (const ring of [0, count - 1]) {
    const loop = p.points.map((q, i) => ({ vertex: role(ring, i), uv: [(q.point.x - minX) / width, (q.point.y - minY) / height] as const }))
    if ((ring === 0) === (angle > 0)) loop.reverse()
    builder.face(`lathe-cap:${ring ? 'end' : 'start'}`, loop)
  }
  return builder.finish(input)
}
