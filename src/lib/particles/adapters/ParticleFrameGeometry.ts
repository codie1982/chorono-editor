import type { Layer, Vec2 } from '@/lib/types'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { ParticleMeasurementFrame } from '../inspection'
import type { PathBounds } from '@/lib/geometry/computePathBounds'
import { projectParticlePosition } from './ParticleProjection'

/** Nearest live physical sample in local pixels even when its art is skipped by display density.
 * Stable serial tie follows complete frame order. No selection/RNG mutation. */
export function pickParticle(frame: ParticleMeasurementFrame | undefined, layer: Layer, worldToLocal: Matrix2D, point: Vec2): string | undefined {
  const source = layer.particleEmitter?.simulation
  if (!frame || !source) return undefined
  const threshold = Math.max(8, (layer.particleEmitter?.particle.size.max ?? 0) / 2)
  let distance = threshold, id: string | undefined
  for (const particle of frame.particles) {
    if (!particle.alive) continue
    const at = projectParticlePosition(particle.position, source.settings.metersPerPixel, worldToLocal)
    const next = Math.hypot(at.x - point.x, at.y - point.y)
    if (next < distance) { distance = next; id = particle.particleId }
  }
  return id
}

/** Enclose all live particles in the requested affine space, independently of display density.
 * Visual size is separate from physical collision radius. */
export function particleFrameBounds(frame: ParticleMeasurementFrame | undefined, layer: Layer, world: Matrix2D, localToSpace: Matrix2D): PathBounds | null {
  const source = layer.particleEmitter?.simulation
  if (!frame || !source || Math.abs(world.determinant()) < 1e-9) return null
  const inverse = world.invert(), scaleStops = layer.particleEmitter?.animation.scaleOverLife?.stops ?? []
  const radius = (Math.max(0, layer.particleEmitter?.particle.size.max ?? 0) / 2 + (layer.particleEmitter?.particle.shape === 'line' ? 1 : 0)) * Math.max(1, ...scaleStops.map(stop => Math.abs(stop.value)))
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const particle of frame.particles) {
    if (!particle.alive) continue
    const at = projectParticlePosition(particle.position, source.settings.metersPerPixel, inverse)
    for (const x of [-radius, radius]) for (const y of [-radius, radius]) {
      const p = localToSpace.applyToPoint({ x: at.x + x, y: at.y + y })
      left = Math.min(left, p.x); top = Math.min(top, p.y); right = Math.max(right, p.x); bottom = Math.max(bottom, p.y)
    }
  }
  return left === Infinity ? null : { x: left, y: top, width: right - left, height: bottom - top }
}
