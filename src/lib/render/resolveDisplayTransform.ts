// ── resolveDisplayTransform ──────────────────────────────────────────────────
//
// Pure helper that computes a layer's RENDERED position/rotation, taking
// keyframe overrides + motionPath + followPath into account. Used by both
// CanvasRenderer (drawing) and SceneCanvas (selection frame / gizmo
// placement) so the editor UI and the canvas stay in sync.
//
// Kept dependency-free: no canvas state, no React, no DOM. Inputs are all
// data — outputs are scalar numbers.

import type { ChronoScene, Layer } from '@/lib/types'
import { getLayerValue, type OverrideMap } from '@/lib/evaluator'
import { evaluateMotionPath } from '@/lib/motionPath'
import { followPathGeometry } from '@/lib/path/followPathSource'
import { defaultPathMotionResolver } from '@/lib/path/PathMotionResolver'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { materializeLayerOverrides } from './materializeOverrides'
import { resolveInstanceLayer } from '@/lib/clone/InstanceResolver'
import type { LayerLookup } from '@/lib/scene/LayerIndex'
import { depth25dFrame } from '../depth25d'

export interface DisplayTransform {
  x: number
  y: number
  rotationDeg: number
  scaleX: number
  scaleY: number
}

/**
 * Resolve unprojected planar placement. The public display wrapper below adds
 * optional 2.5D perspective afterwards; path-space calculations stay planar.
 * Optional lookup must match scene.layers for this evaluated frame. The
 * recursion's visiting set remains shared, preserving parent/follow cycle
 * behavior. Legacy callers without a lookup retain linear source searches.
 *
 * Override order (last wins):
 *   1. Static layer.transform.*
 *   2. Animated tracks (overrides map)
 *   3. layer.motionPath (SVG-string)
 *   4. layer.followPath (binds to another path layer; progress comes from the
 *      `followPath.progress` keyframe track — seeded 0 → 1 by
 *      `assignMotionPathToLayer` on assign, fully editable on the timeline).
 * New bindings align the animated pivot. Older bindings retain their transform
 * origin until explicitly aligned. X/Y translate the follower in scene pixels,
 * never the guide. A singular parent has no well-defined inverse and falls
 * back to the unconstrained transform.
 */
export function resolvePlanarDisplayTransform(
  layer:    Layer,
  scene:    ChronoScene,
  timeMs:   number,
  overrides: OverrideMap,
  visiting = new Set<string>(),
  lookup?: LayerLookup,
): DisplayTransform {
  let x      = getLayerValue(overrides, layer.id, 'transform.x',           layer.transform.x)
  let y      = getLayerValue(overrides, layer.id, 'transform.y',           layer.transform.y)
  let rot    = getLayerValue(overrides, layer.id, 'transform.rotationDeg', layer.transform.rotationDeg)
  const scaleX = getLayerValue(overrides, layer.id, 'transform.scaleX', layer.transform.scaleX)
  const scaleY = getLayerValue(overrides, layer.id, 'transform.scaleY', layer.transform.scaleY)
  // Follow-path references can form cycles in old/imported data. Keep their
  // base transforms usable instead of recursing through their parent chains.
  if (visiting.has(layer.id)) return { x, y, rotationDeg: rot, scaleX, scaleY }
  visiting.add(layer.id)

  // Motion path override (SVG-string-based)
  if (layer.motionPath?.pathData) {
    const off = getLayerValue(overrides, layer.id, 'motionPath.offset', 0)
    const mp  = evaluateMotionPath(layer.motionPath.pathData, off)
    if (mp) {
      x = mp.x; y = mp.y
      if (layer.motionPath.autoRotate) rot = mp.rotationDeg
    }
  }

  // Follow Path override (binds to another path layer's geometry)
  if (layer.followPath) {
    const fp = layer.followPath
    const source = lookup ? lookup.get(fp.pathLayerId) : scene.layers.find(l => l.id === fp.pathLayerId)
    const resolved = source && resolveInstanceLayer(source, scene.layers, 0, lookup)
    const pathLayer = resolved && materializeLayerOverrides(resolved, overrides)
    if (pathLayer) {
      const pathDef = followPathGeometry(pathLayer)
      if (pathDef && pathDef.commands.length > 0) {
        // Progress comes from the timeline track `followPath.progress` (the
        // overrides map). `assignMotionPathToLayer` seeds 0 → 1 keyframes on
        // assign, so the animation is visible AND editable on the timeline.
        // Static fallback applies when no track exists yet.
        const progress = getLayerValue(overrides, layer.id, 'followPath.progress', fp.progress ?? 0)

        const result = defaultPathMotionResolver.resolve(
          pathDef,
          progress,
          0,
          0,
          {
            orientToPath: true,
          },
        )
        const parent = layer.parentId ? (lookup ? lookup.get(layer.parentId) : scene.layers.find(item => item.id === layer.parentId)) : undefined
        const parentMatrix = parent ? pathWorldMatrix(parent, scene, timeMs, overrides, visiting, lookup) : Matrix2D.identity()
        if (Math.abs(parentMatrix.determinant()) >= 1e-9) {
          const inverse = parentMatrix.invert()
          const sourceMatrix = pathWorldMatrix(pathLayer, scene, timeMs, overrides, visiting, lookup)
          const position = sourceMatrix.applyToPoint(result)
          const local = inverse.applyToPoint({
            x: position.x + getLayerValue(overrides, layer.id, 'followPath.offsetX', fp.offsetX ?? 0),
            y: position.y + getLayerValue(overrides, layer.id, 'followPath.offsetY', fp.offsetY ?? 0),
          })
          const radians = result.rotation * Math.PI / 180
          const direction = sourceMatrix.applyToVector({ x: Math.cos(radians), y: Math.sin(radians) })
          const tangent = inverse.applyToVector(direction)
          const length = Math.hypot(tangent.x, tangent.y)
          // Preserve the pre-existing parent-local perpendicular offset channel.
          const perpendicular = getLayerValue(overrides, layer.id, 'followPath.perpendicularOffset', fp.perpendicularOffset ?? 0)
          const pivot = fp.attachment === 'pivot'
          x = local.x + (length > 0 ? tangent.y / length * perpendicular : 0)
            - (pivot ? getLayerValue(overrides, layer.id, 'transform.anchorX', layer.transform.anchorX) : 0)
          y = local.y - (length > 0 ? tangent.x / length * perpendicular : 0)
            - (pivot ? getLayerValue(overrides, layer.id, 'transform.anchorY', layer.transform.anchorY) : 0)
          if (fp.orientToPath && length > 0) {
            // Rotate in scene space first, even under nonuniform/reflected parents.
            const facing = fp.orientToNormal ? inverse.applyToVector({ x: direction.y, y: -direction.x }) : tangent
            rot = Math.atan2(facing.y, facing.x) * 180 / Math.PI
              + getLayerValue(overrides, layer.id, 'followPath.rotationOffset', fp.rotationOffset ?? 0)
          }
        }
      }
    }
  }

  visiting.delete(layer.id)
  return { x, y, rotationDeg: rot, scaleX, scaleY }
}

/** Local → composition matrix without importing resolveLayerWorldMatrix (it
 * calls this resolver). Sharing the visiting set bounds follow/parent cycles. */
function pathWorldMatrix(layer: Layer, scene: ChronoScene, timeMs: number, overrides: OverrideMap,
  visiting: Set<string>, lookup?: LayerLookup): Matrix2D {
  const chain: Layer[] = [], parents = new Set<string>()
  let item: Layer | undefined = layer
  while (item && !parents.has(item.id)) {
    parents.add(item.id)
    chain.unshift(item)
    const parentId: string | undefined = item.parentId
    item = parentId ? (lookup ? lookup.get(parentId) : scene.layers.find(candidate => candidate.id === parentId)) : undefined
  }
  let matrix = Matrix2D.identity()
  for (const item of chain) {
    const display = resolvePlanarDisplayTransform(item, scene, timeMs, overrides, visiting, lookup)
    const anchorX = getLayerValue(overrides, item.id, 'transform.anchorX', item.transform.anchorX)
    const anchorY = getLayerValue(overrides, item.id, 'transform.anchorY', item.transform.anchorY)
    matrix = matrix.translate(display.x + anchorX, display.y + anchorY).rotate(display.rotationDeg)
      .scale(display.scaleX, display.scaleY).translate(-anchorX, -anchorY)
  }
  return matrix
}

/** Optional camera correction in parent-local coordinates, kept distinct from
 * authored affine transforms. The callback evaluates unprojected parent math;
 * path following and rig evaluation continue to operate in the original plane. */
export function resolveLayerProjectionMatrix(layer: Layer, scene: ChronoScene, timeMs: number,
  overrides: OverrideMap, lookup?: LayerLookup): Matrix2D {
  const frame = depth25dFrame(scene, overrides)
  if (!frame) return Matrix2D.identity()
  return frame.localProjection(layer, () => {
    const parent = layer.parentId ? (lookup ? lookup.get(layer.parentId) : scene.layers.find(item => item.id === layer.parentId)) : undefined
    return parent ? pathWorldMatrix(parent, scene, timeMs, overrides, new Set(), lookup) : Matrix2D.identity()
  })
}

/** Display-only TRS: planar animation/path placement followed by the optional
 * Z camera projection. Flat scenes return the original planar calculation.
 * Never write these projected values into saved transforms or animation keys. */
export function resolveDisplayTransform(layer: Layer, scene: ChronoScene, timeMs: number,
  overrides: OverrideMap, visiting = new Set<string>(), lookup?: LayerLookup): DisplayTransform {
  const base = resolvePlanarDisplayTransform(layer, scene, timeMs, overrides, visiting, lookup)
  if (!scene.composition?.depth25d?.enabled || scene.composition.depth25d.schemaVersion === 2 || layer.camera25d) return base
  const correction = resolveLayerProjectionMatrix(layer, scene, timeMs, overrides, lookup)
  const ax = getLayerValue(overrides, layer.id, 'transform.anchorX', layer.transform.anchorX)
  const ay = getLayerValue(overrides, layer.id, 'transform.anchorY', layer.transform.anchorY)
  const pivot = correction.applyToPoint({ x: base.x + ax, y: base.y + ay })
  return { ...base, x: pivot.x - ax, y: pivot.y - ay, scaleX: base.scaleX * correction.a, scaleY: base.scaleY * correction.d }
}
