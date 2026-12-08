import type { Vec2 } from '@/lib/geometry/CoordinateSystem'

/** A host-owned player pose sampler. The Game runtime supplies contiguous
 * fixed tick times. Points are returned in centered composition design units.
 * Implementations must release source references and playback state on dispose. */
export interface GameHandPoseSampler {
  sample(timeMs: number): void
  point(layerId: string, localOffset: Readonly<Vec2>): Readonly<Vec2>
  dispose(): void
}
