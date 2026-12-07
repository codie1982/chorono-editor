import type { PolyStage } from '../polyStackSource'
import { clipConvexPolyStage } from '../../poly/clipConvexPolyStage'
import type { MirrorAxis } from './mirrorSettings'

/** Mirror's axis-specific plane, retaining the original source IDs, exact
 * axis snapping and coplanar/open-seam policy. */
export function bisectPolyStage(input: PolyStage, stageId: string, axis: MirrorAxis, offset: number, negative: boolean): PolyStage {
  const coords = input.mesh.vertices.map(vertex => vertex.position[axis])
  const epsilon = Math.max(1e-9, (Math.max(...coords) - Math.min(...coords)) * 1e-8)
  return clipConvexPolyStage(input, {
    stageId, epsilon, namespace: 'poly-mirror-bisect-v1', uvNamespace: 'poly-mirror-bisect-uv-v1', label: 'Mirror bisect',
    distance: p => (p[axis] - offset) * (negative ? -1 : 1),
    snap: p => { p[axis] = offset; return p },
  })
}
