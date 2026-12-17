import { hasSpatial25D } from '@/lib/depth25d/SpatialFrame'
import { hasTransformDriver } from '@/lib/scene/properties/hasTransformDriver'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import type { ChronoScene, Layer, Transform } from '@/lib/types'
import { type OverrideMap } from '@/lib/evaluator'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { layerTransformMatrix as transformMatrix } from '@/lib/geometry/layerTransformMatrix'
import { createLayerWorldMatrixResolver } from '@/lib/geometry/resolveLayerWorldMatrix'
import { resolvePlanarDisplayTransform, resolveLayerProjectionMatrix } from '@/lib/render/resolveDisplayTransform'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import { resolveSelectionRoots } from '@/lib/selection/selectionRoots'
import { depth25dFrame } from '@/lib/depth25d'
import { transformAxisFrame, type TransformSpace } from './transformAxes'
import { wrapAngle180, type Point } from './rotateMath'

export interface PreparedTransformTarget {
  readonly id: string
  /** Borrowed source layer from the immutable gesture-start scene. */
  readonly originalLayer: Layer
  /** Evaluated parent-local TRS; the authored local anchor remains unchanged. */
  readonly transform: Readonly<Transform>
  /** Placement basis: displayed parent plus local depth correction in 2.5D.
   * Multiplying by the unprojected local TRS gives the displayed world matrix. */
  readonly parentWorld: Matrix2D
  readonly worldToParent: Matrix2D
  readonly worldMatrix: Matrix2D
  readonly explicitPivot?: boolean
  readonly individual?: boolean
  readonly localAxes?: Matrix2D
  readonly worldPivot: Readonly<Point>
}

export interface TransformPreparationOptions {
  /** Center of root world-pivot bounds, or the active root's actual pivot. */
  pivotMode?: 'selectionCenter' | 'active' | 'individual'
  transformSpace?: TransformSpace
  activeId?: string
}

export interface TransformDiagnostic { ok: false; reason: string; layerId?: string }
export type TransformPreparation = TransformDiagnostic | {
  ok: true; targets: PreparedTransformTarget[]; pivot: Point; activeTarget: PreparedTransformTarget
}
/** Complete evaluated pose. Commit adapters must diff against the matching
 * target.transform and patch only those channels onto originalLayer.transform;
 * copying this entire pose into source would stamp unrelated animation values. */
export interface TransformChange { id: string; originalLayer: Layer; transform: Transform }
export type TransformEditResult = TransformDiagnostic | { ok: true; changes: TransformChange[] }

/** Return a diagnostic instead of partially preparing/applying a selection. */
function failure(reason: string, layerId?: string): TransformDiagnostic {
  return { ok: false, reason, ...(layerId ? { layerId } : {}) }
}

/**
 * Capture one immutable frame for a viewport transform gesture. Existing IDs
 * are resolved in authored scene order; selected descendants are removed so a
 * hierarchy receives one world delta. A selected child alone remains a target.
 * Missing/cyclic/deep hierarchies, inherited locks/freeze, singular parents and
 * target-owned signal drivers return an all-or-none diagnostic. Ordinary keys
 * and evaluated/animated parent transforms are supported. No source is mutated.
 *
 * `timeMs` is composition time in ms; supplied overrides must describe that
 * same scene/frame. Returned matrices/points use composition pixels. A single
 * target uses its actual pivot. Selection center means the bounding-box center
 * of ROOT PIVOTS, not geometry bounds or all selected descendants. Active mode
 * uses the selected root containing activeId. activeTarget exposes that root
 * (or the first authored root) independently of the chosen pivot. Original layers are borrowed;
 * copied transforms are frozen. Discard snapshots when time/source/scope changes.
 */
export function prepareTransformTargets(
  scene: ChronoScene, selectedIds: readonly string[] | ReadonlySet<string>, timeMs: number,
  overrides?: OverrideMap, options: TransformPreparationOptions = {},
): TransformPreparation {
  if (hasSpatial25D(scene)) return failure('Use perspective translation or switch to Flat view for affine geometry tools.')
  if (!Number.isFinite(timeMs) || timeMs < 0) return failure('Transform time must be a non-negative finite number.')
  const selected = new Set(selectedIds), index = new LayerIndex(scene.layers)
  if (!selected.size) return failure('Select one or more layers to transform.')
  const selection = resolveSelectionRoots(scene.layers, selected, index)
  if (!selection.ok) return selection
  const { roots, ancestors } = selection
  const frame = overrides ?? evaluateSceneFrame(scene, timeMs).overrides
  const depth = depth25dFrame(scene, frame)
  const worldFor = createLayerWorldMatrixResolver(scene, timeMs, frame, index)
  const targets: PreparedTransformTarget[] = []
  for (const layer of roots) {
    if (layer.camera25d) return failure('Use the 2.5D viewport camera Z control.', layer.id)
    if (depth && !depth.visible(layer)) return failure('This plane is clipped by the 2.5D camera. Adjust its Z in viewport settings.', layer.id)
    if ([layer, ...ancestors.get(layer.id)!].some(item => item.locked || item.frozen)) {
      return failure('Unlock and unfreeze the layer and its parents before transforming.', layer.id)
    }
    if (hasTransformDriver(scene, layer)) return failure('Bake or convert the transform driver before editing its rendered pose.', layer.id)
    const parent = layer.parentId ? index.get(layer.parentId) : undefined
    const baseParent = parent ? worldFor(parent) : Matrix2D.identity()
    const parentWorld = scene.composition.depth25d?.enabled
      ? baseParent.multiply(resolveLayerProjectionMatrix(layer, scene, timeMs, frame, index)) : baseParent
    if (parentWorld.toArray().some(value => !Number.isFinite(value)) || Math.abs(parentWorld.determinant()) < 1e-9) {
      return failure('The parent transform is singular or non-finite.', layer.id)
    }
    const transform = Object.freeze({ ...layer.transform, ...resolvePlanarDisplayTransform(layer, scene, timeMs, frame, undefined, index) })
    if (Object.values(transform).some(value => !Number.isFinite(value))) return failure('The displayed transform is non-finite.', layer.id)
    const worldMatrix = parentWorld.multiply(transformMatrix(transform))
    const worldPivot = Object.freeze(parentWorld.applyToPoint({ x: transform.x + transform.anchorX, y: transform.y + transform.anchorY }))
    targets.push({ id: layer.id, originalLayer: layer, transform, parentWorld, worldToParent: parentWorld.invert(), worldMatrix, worldPivot,
      explicitPivot: roots.length > 1 && !!options.pivotMode,
      individual: roots.length > 1 && options.pivotMode === 'individual',
      localAxes: options.transformSpace === 'local' ? transformAxisFrame('local', worldMatrix) : undefined })
  }
  const active = options.activeId && targets.find(target => target.id === options.activeId
    || ancestors.get(options.activeId!)?.some(parent => parent.id === target.id))
  const pivots = targets.map(target => target.worldPivot)
  const pivot = options.pivotMode === 'active' && active ? { ...active.worldPivot } : {
    x: (Math.min(...pivots.map(point => point.x)) + Math.max(...pivots.map(point => point.x))) / 2,
    y: (Math.min(...pivots.map(point => point.y)) + Math.max(...pivots.map(point => point.y))) / 2,
  }
  return { ok: true, targets, pivot, activeTarget: active || targets[0] }
}

/** Move all captured roots by a composition-pixel vector. The inverse parent
 * linear map converts each delta; original rotation/scale signs are preserved.
 * Results are fresh transforms, not applied scenes; callers own undo/auto-key. */
export function translateTransformTargets(targets: readonly PreparedTransformTarget[], deltaWorld: Point, lockedFrame?: Matrix2D): TransformEditResult {
  if (![deltaWorld.x, deltaWorld.y].every(Number.isFinite)) return failure('Translation must be finite.')
  const changes: TransformChange[] = []
  for (const target of targets) {
    const move = lockedFrame && target.localAxes
      ? target.localAxes.applyToVector(lockedFrame.invert().applyToVector(deltaWorld)) : deltaWorld
    const delta = target.worldToParent.applyToVector(move)
    const x = target.transform.x + delta.x, y = target.transform.y + delta.y
    if (![x, y].every(Number.isFinite)) return failure('Translation produces a non-finite transform.', target.id)
    changes.push({ id: target.id, originalLayer: target.originalLayer, transform: { ...target.transform, x, y } })
  }
  return { ok: true, changes }
}

/** Convert a parent-local affine result back to the layer's fixed-anchor TRS.
 * Matrix2D owns decomposition. Recomposition rejects shear with relative 1e-7
 * tolerance (1e-7 absolute near unit scale); determinant <1e-9 is singular.
 * Choose the equivalent reflection/angle representation nearest the baseline
 * so negative scaleX and authored winding do not jump to an unrelated channel. */
function matrixTransform(matrix: Matrix2D, previous: Readonly<Transform>): Transform | null {
  if (matrix.toArray().some(value => !Number.isFinite(value)) || Math.abs(matrix.determinant()) < 1e-9) return null
  const parts = matrix.decompose()
  const flip = previous.scaleX < 0 ? -1 : 1
  const scaleX = parts.scaleX * flip, scaleY = parts.scaleY * flip
  const rotationDeg = previous.rotationDeg + wrapAngle180(parts.rotation + (flip < 0 ? 180 : 0) - previous.rotationDeg)
  const linear = Matrix2D.rotation(rotationDeg).scale(scaleX, scaleY)
  const tolerance = 1e-7 * Math.max(1, Math.abs(matrix.a), Math.abs(matrix.b), Math.abs(matrix.c), Math.abs(matrix.d))
  if (Math.max(Math.abs(matrix.a - linear.a), Math.abs(matrix.b - linear.b), Math.abs(matrix.c - linear.c), Math.abs(matrix.d - linear.d)) > tolerance) return null
  const anchor = linear.applyToVector({ x: previous.anchorX, y: previous.anchorY })
  const result = { ...previous, x: matrix.e - previous.anchorX + anchor.x, y: matrix.f - previous.anchorY + anchor.y, rotationDeg, scaleX, scaleY }
  // Preserve channels affected only by matrix roundoff, so a rotation about
  // the actual anchor does not accidentally author position/scale keys.
  for (const field of ['x', 'y', 'rotationDeg', 'scaleX', 'scaleY'] as const) {
    if (Math.abs(result[field] - previous[field]) <= Number.EPSILON * 64 * Math.max(1, Math.abs(result[field]), Math.abs(previous[field]))) {
      result[field] = previous[field]
    }
  }
  return result
}

/** Apply one world affine to captured roots; never return a partly transformed
 * selection. Parent inverses are fixed at gesture start, not preview-dependent. */
export function applyWorldTransform(targets: readonly PreparedTransformTarget[], world: Matrix2D): TransformEditResult {
  const changes: TransformChange[] = []
  for (const target of targets) {
    const transform = matrixTransform(target.worldToParent.multiply(world).multiply(target.worldMatrix), target.transform)
    if (!transform) return failure('This world transform requires shear or a singular TRS that the layer cannot represent.', target.id)
    changes.push({ id: target.id, originalLayer: target.originalLayer, transform })
  }
  return { ok: true, changes }
}

/** Evaluate one affine per root in individual mode. Abort the whole gesture
 * if any local result is not representable by an anchored TRS. */
function perOrigin(targets: readonly PreparedTransformTarget[], edit: (target: PreparedTransformTarget) => TransformEditResult): TransformEditResult {
  const changes: TransformChange[] = []
  for (const target of targets) {
    const result = edit({ ...target, individual: false })
    if (!result.ok) return result
    changes.push(...result.changes)
  }
  return { ok: true, changes }
}

/** Rotate composition axes by delta degrees around the common world pivot.
 * This is a world rotation, unlike single-object parent-axis pointer rotation.
 * Nonuniform parents may require unsupported shear and return a diagnostic. */
export function rotateTransformTargets(targets: readonly PreparedTransformTarget[], pivotWorld: Point, deltaDeg: number): TransformEditResult {
  if (![pivotWorld.x, pivotWorld.y, deltaDeg].every(Number.isFinite)) return failure('Rotation and pivot must be finite.')
  if (targets[0]?.individual) return perOrigin(targets, target => target.localAxes
    ? { ok: true, changes: [{ id: target.id, originalLayer: target.originalLayer,
      transform: { ...target.transform, rotationDeg: wrapAngle180(target.transform.rotationDeg + deltaDeg) } }] }
    : rotateTransformTargets([target], target.worldPivot, deltaDeg))
  if (deltaDeg === 0) return { ok: true, changes: targets.map(target => ({ id: target.id, originalLayer: target.originalLayer, transform: { ...target.transform } })) }
  return applyWorldTransform(targets, Matrix2D.translation(pivotWorld.x, pivotWorld.y).rotate(deltaDeg).translate(-pivotWorld.x, -pivotWorld.y))
}

/** Scale composition axes about a common world pivot. Signed nonzero factors
 * support reflection; callers choose sensitivity/snapping. Rotated/nonuniform
 * combinations requiring shear fail explicitly; no approximate pose is written.
 * Optional axisFrame is a nonsingular, translation-free composition-space basis;
 * Local callers pass the active root's normalized world columns. The same
 * affine acts on all roots about the common pivot, preserving group spacing. */
export function scaleTransformTargets(targets: readonly PreparedTransformTarget[], pivotWorld: Point, factorX: number, factorY: number, axisFrame?: Matrix2D): TransformEditResult {
  if (![pivotWorld.x, pivotWorld.y, factorX, factorY].every(Number.isFinite) || factorX === 0 || factorY === 0) return failure('Scale factors must be finite and nonzero; pivot must be finite.')
  if (targets[0]?.individual) return perOrigin(targets, target =>
    scaleTransformTargets([target], target.worldPivot, factorX, factorY, target.localAxes))
  if (factorX === 1 && factorY === 1) return { ok: true, changes: targets.map(target => ({ id: target.id, originalLayer: target.originalLayer, transform: { ...target.transform } })) }
  if (axisFrame && (!axisFrame.toArray().every(Number.isFinite) || Math.abs(axisFrame.determinant()) < 1e-9)) return failure('Scale axes must be finite and nonsingular.')
  const scale = axisFrame ? axisFrame.scale(factorX, factorY).multiply(axisFrame.invert()) : Matrix2D.scale(factorX, factorY)
  return applyWorldTransform(targets, Matrix2D.translation(pivotWorld.x, pivotWorld.y).multiply(scale).translate(-pivotWorld.x, -pivotWorld.y))
}
