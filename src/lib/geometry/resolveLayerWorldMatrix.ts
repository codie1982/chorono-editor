import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import type { ChronoScene, Layer } from '@/lib/types'
import { type OverrideMap } from '@/lib/evaluator'
import { createEvaluatedWorldMatrixResolver, resolveWorldMatrix } from './evaluatedWorldMatrix'
import { Matrix2D } from './Matrix2D'
import type { LayerLookup } from '@/lib/scene/LayerIndex'

/** Legacy layer-local affine: matches flat/v1 Canvas2D scene traversal. V2
 * cards retain their unprojected planar affine here; a projective camera cannot
 * be represented by Matrix2D. Spatial consumers must use SpatialFrame/project
 * or resolveLayerWorldBounds rather than treating this as a displayed matrix.
 * Optional lookup is borrowed from this exact scene/frame; it changes lookup
 * cost only. Ordering, cyclic-parent truncation and override semantics remain.
 */
export function resolveLayerWorldMatrix(
  layer: Layer,
  scene: ChronoScene,
  timeMs = 0,
  overrides?: OverrideMap,
  lookup?: LayerLookup,
): Matrix2D {
  const frameOverrides = overrides ?? evaluateSceneFrame(scene, timeMs).overrides
  return resolveWorldMatrix(layer, scene, timeMs, frameOverrides, lookup)
}

/** Resolve many matrices from one borrowed frame, evaluating the scene only if omitted. */
export function createLayerWorldMatrixResolver(scene: ChronoScene, timeMs = 0,
  overrides?: OverrideMap, lookup?: LayerLookup): (layer: Layer) => Matrix2D {
  return createEvaluatedWorldMatrixResolver(scene, timeMs, overrides ?? evaluateSceneFrame(scene, timeMs).overrides, lookup)
}

/** Source-plane affine for representation/hierarchy conversion. Camera
 * projection is intentionally excluded; authoring must not bake a view into XY.
 * Same override/path/parent semantics as the displayed matrix otherwise. */
export function resolvePlanarLayerWorldMatrix(layer: Layer, scene: ChronoScene, timeMs = 0,
  overrides?: OverrideMap, lookup?: LayerLookup): Matrix2D {
  const planar = scene.composition.depth25d?.enabled ? { ...scene,
    composition: { ...scene.composition, depth25d: { ...scene.composition.depth25d, enabled: false } } } : scene
  return resolveLayerWorldMatrix(layer, planar, timeMs, overrides, lookup)
}
