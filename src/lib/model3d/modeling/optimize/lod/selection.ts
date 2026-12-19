/** Projection of the nearest visible surface of one model instance. Model
 * scale bounds a unit of local displacement in world metres, including
 * instance calibration and non-uniform node transforms. Angles are radians. */
export type LodView = {
  readonly heightPx: number
  readonly metresPerUnit: number
} & (
  | { readonly projection: 'perspective'; readonly fovY: number; readonly depthMetres: number }
  | { readonly projection: 'orthographic'; readonly heightMetres: number }
)

export type LodSelection =
  | { readonly mode: 'fixed'; readonly level: number }
  | { readonly mode: 'viewport'; readonly view: LodView; readonly previous?: number; readonly tolerancePx?: number; readonly hysteresis?: number }
  | { readonly mode: 'shot'; readonly views: readonly LodView[]; readonly tolerancePx?: number }

/** Convert local geometric deviation to vertical output pixels. A perspective
 * camera sees 2 z tan(fovY / 2) world metres vertically. Supply positive
 * nearest depth after clipping, never the distance to the object origin.
 * See https://meshoptimizer.org/#simplification for the projected metric. */
function pixelsPerUnit(view: LodView): number {
  if (!Number.isSafeInteger(view.heightPx) || view.heightPx < 1 ||
      !Number.isFinite(view.metresPerUnit) || view.metresPerUnit <= 0)
    throw Error('LOD requires positive viewport height and model scale.')
  let height: number
  if (view.projection === 'perspective' && view.fovY > 0 && view.fovY < Math.PI)
    height = 2 * view.depthMetres * Math.tan(view.fovY / 2)
  else if (view.projection === 'orthographic') height = view.heightMetres
  else throw Error('LOD requires a supported camera and vertical field of view.')
  const scale = view.heightPx * view.metresPerUnit / height
  if (!Number.isFinite(scale) || scale <= 0) throw Error('Invalid LOD projection depth or height.')
  return scale
}

/** Select the coarsest eligible level, ordered from original to lowest
 * triangle count. Errors must be nondecreasing sampled distances in local
 * units. A shot is resolved once using its greatest magnification, regardless
 * of frame order. Omit previous on a cut, camera change or new profile.
 * A viewport keeps its current level inside the dead band. No history is
 * stored or shared between callers. Unsupported inputs raise before use. */
export function selectMeshLod(errors: readonly number[], selection: LodSelection): number {
  if (errors[0] !== 0 || errors.some((v,i) => !Number.isFinite(v) || (i > 0 && v < errors[i-1])))
    throw Error('LOD requires ordered finite local errors starting at zero.')
  const index = (level: number) => {
    if (!Number.isInteger(level) || level < 0 || level >= errors.length) throw Error('Unknown LOD level.')
    return level
  }
  if (selection.mode === 'fixed') return index(selection.level)
  const tolerance = selection.tolerancePx ?? 1
  if (!Number.isFinite(tolerance) || tolerance <= 0) throw Error('LOD tolerance must be positive in pixels.')
  let scale = 0, previous: number | undefined, hysteresis = 0
  if (selection.mode === 'viewport') {
    scale = pixelsPerUnit(selection.view)
    hysteresis = selection.hysteresis ?? .15
    if (!Number.isFinite(hysteresis) || hysteresis < 0 || hysteresis >= 1)
      throw Error('LOD hysteresis must be in [0, 1).')
    if (selection.previous !== undefined) previous = index(selection.previous)
  } else if (selection.mode === 'shot' && selection.views.length) {
    for (const view of selection.views) scale = Math.max(scale, pixelsPerUnit(view))
  } else throw Error('LOD requires at least one view per shot.')
  let level = 0
  for (let i=1; i<errors.length; i++) {
    const factor = previous === undefined ? 1 : i > previous ? 1 - hysteresis : 1 + hysteresis
    if (errors[i] * scale > tolerance * factor) break
    level = i
  }
  return level
}
