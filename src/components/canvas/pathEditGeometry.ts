import type { ChronoScene, Layer } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { transformBezierPath } from '@/lib/path/transformBezierPath'
import { getEditablePath } from '@/lib/path/editablePath'

/** Resolve a native or Custom stroke contour for composition-space picking/display and
 * local-space edits. Handles and anchors share the exact rendered affine
 * matrix. Singular matrices decline editing; path connectivity and metadata
 * are preserved. Returned records are transient and not scene/undo data. */
export function resolvePathEditGeometry(layer: Layer, scene: ChronoScene,
  timeMs: number, overrides?: OverrideMap) {
  const localPath = getEditablePath(layer)
  if (!localPath || layer.instanceOf || layer.locked || layer.frozen || layer.hidden) return null
  const worldMatrix = resolveLayerWorldMatrix(layer, scene, timeMs, overrides)
  if (Math.abs(worldMatrix.determinant()) < 1e-9) return null
  const worldPath = transformBezierPath(localPath, worldMatrix)
  return { worldMatrix, worldToLocal: worldMatrix.invert(), worldPath, localPath }
}
