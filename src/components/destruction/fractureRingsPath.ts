import type { FracturePoint2D } from '@/lib/types/fracture'

/** Serialize projected composition-pixel rings as one SVG path. Callers use
 * the even-odd fill rule so inner rings remain empty under any winding. */
export function fractureRingsPath(rings: readonly (readonly FracturePoint2D[])[]): string {
  return rings.map(ring => ring.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x} ${y}`).join(' ') + ' Z').join(' ')
}
