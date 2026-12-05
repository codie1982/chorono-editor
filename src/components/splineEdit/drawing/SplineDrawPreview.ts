import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { PathDefinition } from '@/lib/geometry/PathCommand'

/** Transient composition-pixel geometry. Guides are separate from authored paint. */
export interface SplineDrawPreview {
  path: PathDefinition
  points?: readonly (Vec2 & { in?: Vec2; out?: Vec2 })[]
}
