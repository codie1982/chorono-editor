import type { Vec2 } from '@/lib/types'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { ParticleVector } from '../inspection'

/**
 * Explicit physics preview projection, shared by paint/picking/bounds. Plane2d
 * SI world coordinates map to composition pixels, then through the current
 * emitter inverse (held particles must not follow a moving emitter). World3d
 * uses a fixed isometric layer-local preview; it is not a model camera adapter.
 * Invalid dimension/scale or a singular current matrix fails explicitly.
 */
export function projectParticlePosition(position: ParticleVector, metersPerPixel: number, worldToLocal: Matrix2D): Vec2 {
  if (!(metersPerPixel > 0) || !Number.isFinite(metersPerPixel)) throw new Error('Invalid particle projection scale')
  return position.length === 2 ? worldToLocal.applyToPoint({ x: position[0] / metersPerPixel, y: position[1] / metersPerPixel })
    : { x: (position[0] + position[2] * 0.5) / metersPerPixel, y: (-position[1] + position[2] * 0.25) / metersPerPixel }
}
