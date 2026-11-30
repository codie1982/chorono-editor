import type { Vec2 } from '../../geometry/CoordinateSystem'
import { planarOffsetJoin } from '../../geometry/planar/offsetJoin'

/** Preserve the public 2D spline pixel/Y-down join API while sharing the
 * coordinate-neutral line/arc calculation with 3D face-plane Inset. Converts
 * only the historical tolerancePx option name; positions/units/signs/results
 * are unchanged. Source remains borrowed and output points are detached. */
export function offsetJoin(p: Vec2, u: Vec2, v: Vec2, distance: number,
  settings: { join: 'miter' | 'round' | 'bevel'; miterLimit: number; tolerancePx: number }) {
  return planarOffsetJoin(p, u, v, distance, { join: settings.join, miterLimit: settings.miterLimit, tolerance: settings.tolerancePx })
}
