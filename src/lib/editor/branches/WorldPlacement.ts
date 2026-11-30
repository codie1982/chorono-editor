import type { ChronoScene, Layer, Transform } from '../../types'
import { resolvePlanarLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'
import { accumulatedDepth25D, assertDepth25DZ } from '../../depth25d'
import { Matrix2D } from '../../geometry/Matrix2D'
import { LayerIndex } from '../../scene/LayerIndex'
import { propertyPathsOverlap } from '../../scene/properties/propertyPathsOverlap'

/** Shared Explorer script/UI guard for a constant source-to-parent transform.
 * Transform tracks (even empty/controller tracks), path constraints and bound
 * transform inputs require an explicit bake or script keepWorld:false. Does
 * not reject a descendant's animation when its root world matrix stays fixed.
 * The rebasing mode permits pivot/IK only when the caller transports the whole
 * rig. Other transform drivers still reject without mutating source.
 */
export function assertStaticTransform(scene: ChronoScene, ids: readonly string[], mode: 'static' | 'rebase-pivot-links' = 'static'): void {
  const transformPath = (path: string) => propertyPathsOverlap(path, 'transform') || propertyPathsOverlap(path, 'depth25d')
  const index = new LayerIndex(scene.layers)
  for (const id of ids) {
    const layer = index.get(id)
    if (!layer) throw new Error(`Layer '${id}' was not found.`)
    if ((mode === 'static' && (layer.pivotLink2d || layer.twoBoneIK2d)) || layer.followPath || layer.motionPath
      || Object.keys(layer.paramBindings ?? {}).some(transformPath)
      || Object.keys(layer.propertyExpressions?.fields ?? {}).some(transformPath)
      || scene.bindings.some(binding => binding.target.type === 'layerProperty' && binding.target.layerId === id && transformPath(binding.target.property ?? ''))
      || scene.parameterWires?.some(wire => wire.enabled && wire.target.layerId === id && transformPath(wire.target.propertyPath))
      || scene.timelines.some(timeline => timeline.tracks.some(track => propertyPathsOverlap(track.target, `layers.${id}.transform`) || propertyPathsOverlap(track.target, `layers.${id}.depth25d`)))) {
      throw new Error('Preserving world placement for animated transforms requires baking first; use keepWorld:false for an intentional local-space move.')
    }
  }
}

/** Preserve unprojected affine placement AND accumulated depth during a static
 * keep-world reparent. Camera motion remains live, so this is valid for every
 * camera Z. Callers first apply assertStaticTransform to old/new ancestor chains.
 * No source mutation; unsupported shear/range uses the existing explicit errors. */
export function reparentSourcePlacement(scene: ChronoScene, layer: Layer, parentId: string | undefined, timeMs = 0): Pick<Layer, 'transform' | 'depth25d'> {
  const index = new LayerIndex(scene.layers), parent = parentId ? index.get(parentId) : undefined
  const relevant=new Set<string>([layer.id,...(parent?[parent.id]:[])])
  for(const id of Array.from(relevant)){let current=index.get(id);const seen=new Set<string>();while(current&&!seen.has(current.id)){
    seen.add(current.id)
    if(current.depth25d?.tiltXDeg||current.depth25d?.tiltYDeg)throw new Error('Keep-world reparent of tilted cards requires a spatial transform bake. Use keepWorld:false for an intentional local move.')
    current=current.parentId?index.get(current.parentId):undefined
  }}
  const world = resolvePlanarLayerWorldMatrix(layer, scene, timeMs, undefined, index)
  const parentWorld = parent ? resolvePlanarLayerWorldMatrix(parent, scene, timeMs, undefined, index) : Matrix2D.identity()
  const overrides = new Map(), depths = new Map<string, number>()
  const depth = accumulatedDepth25D(layer, index, overrides, depths) - (parent ? accumulatedDepth25D(parent, index, overrides, depths) : 0)
  assertDepth25DZ(depth)
  return { transform: localTransform(parentWorld.invert().multiply(world), layer.transform),
    ...(layer.depth25d || depth !== 0 ? { depth25d: { ...layer.depth25d, z: depth } } : {}) }
}
/** Convert a 2D affine matrix to the existing anchored TRS source contract.
 * Position is composition/parent-local px and rotation degrees. Preserves
 * anchors and unrelated transform fields. Rejects nonfinite/singular matrices
 * (det < 1e-9) and shear (linear reconstruction residual > 1e-6), rather than
 * approximating artwork. Reuses Matrix2D decomposition; caller owns output.
 */
export function localTransform(matrix: Matrix2D, previous: Transform): Transform {
  if (matrix.toArray().some(value => !Number.isFinite(value))) throw new Error('Cannot preserve a non-finite transform.')
  const d = matrix.decompose()
  if (Math.abs(matrix.determinant()) < 1e-9) throw new Error('Cannot preserve a singular transform.')
  const reconstructed = Matrix2D.rotation(d.rotation).scale(d.scaleX, d.scaleY)
  if (Math.max(Math.abs(matrix.a - reconstructed.a), Math.abs(matrix.b - reconstructed.b), Math.abs(matrix.c - reconstructed.c), Math.abs(matrix.d - reconstructed.d)) > 1e-6) {
    throw new Error('This hierarchy change requires shear, which a layer transform cannot represent. Use keepWorld:false or bake the geometry first.')
  }
  // Canvas transform = T(x+anchor) R S T(-anchor).
  const anchor = reconstructed.applyToVector({ x: previous.anchorX, y: previous.anchorY })
  return { ...previous, x: matrix.e - previous.anchorX + anchor.x, y: matrix.f - previous.anchorY + anchor.y,
    rotationDeg: d.rotation, scaleX: d.scaleX, scaleY: d.scaleY }
}
