import type { ChronoScene, Layer } from '../types'
import type { OverrideMap } from '../evaluator'
import { accumulatedDepth25D, sampleDepth25DZ } from './LayerDepth'
import { LayerIndex } from '../scene/LayerIndex'
import { Matrix2D } from '../geometry/Matrix2D'

/** Immutable, frame-local camera/depth queries. X right, Y down, Z away from
 * the camera; all distances are composition pixels. Camera looks along +Z at
 * the composition center. Near-plane rejection uses distance <= near, with no
 * perspective clamping or back-face mirroring. Groups retain compositor scopes.
 * Holds borrowed scene/override references and a bounded depth memo only; no
 * DOM, GPU, timers or per-frame vertex buffers. */
export class Depth25DFrame {
  private readonly index: LayerIndex
  private readonly depths = new Map<string, number>()
  readonly cameraZ: number
  readonly focalLength: number
  readonly near: number

  constructor(private readonly scene: ChronoScene, private readonly overrides: OverrideMap) {
    this.index = new LayerIndex(scene.layers)
    const camera = this.index.get(scene.composition.depth25d!.cameraId)
    if (!camera?.camera25d || camera.type !== 'group' || camera.parentId || camera.instanceOf || this.index.childrenOf(camera.id).length) {
      throw new Error('2.5D requires an independent empty camera controller. Choose a valid camera in Viewport settings.')
    }
    this.cameraZ = sampleDepth25DZ(camera, overrides)
    this.focalLength = camera.camera25d.focalLength
    this.near = camera.camera25d.near
  }

  /** Sum local Z through ancestors once per frame. Missing parents truncate as
   * in existing matrix queries; cycles fail explicitly rather than inventing Z. */
  depth(layer: Layer): number {
    return accumulatedDepth25D(layer, this.index, this.overrides, this.depths)
  }

  /** Finite front-facing scale, or null for an entire plane clipped by near. */
  scale(layer: Layer): number | null {
    const distance = this.depth(layer) - this.cameraZ
    return distance > this.near ? this.focalLength / distance : null
  }

  /** Plane visibility includes ancestor clipping. Nonvisual camera controllers
   * have no viewport body/gizmo; selection in the scene tree remains available. */
  visible(layer: Layer): boolean {
    if (layer.camera25d) return false
    const seen = new Set<string>()
    let current: Layer | undefined = layer
    while (current) {
      if (seen.has(current.id) || this.scale(current) === null) return false
      seen.add(current.id)
      current = current.parentId ? this.index.get(current.parentId) : undefined
    }
    return true
  }

  /** Affine correction BEFORE the ordinary local TRS. For planar parent world W,
   * this is W^-1 P(parentZ)^-1 P(layerZ) W. Uniform perspective scale commutes
   * with any nonsingular planar linear transform, preserving TRS/no new shear.
   * A collapsed parent already paints zero area and keeps its legacy behavior. */
  localProjection(layer: Layer, parentWorld: () => Matrix2D): Matrix2D {
    if (layer.camera25d) return Matrix2D.identity()
    const parent = layer.parentId ? this.index.get(layer.parentId) : undefined
    const scale = this.scale(layer) ?? 1, parentScale = parent ? this.scale(parent) ?? 1 : 1
    const ratio = scale / parentScale
    if (ratio === 1) return Matrix2D.identity()
    const matrix = parentWorld()
    if (Math.abs(matrix.determinant()) < 1e-9) return Matrix2D.identity()
    const center = matrix.invert().applyToPoint({ x: this.scene.composition.width / 2, y: this.scene.composition.height / 2 })
    return new Matrix2D(ratio, 0, 0, ratio, (1 - ratio) * center.x, (1 - ratio) * center.y)
  }
}

const frames = new WeakMap<ChronoScene, WeakMap<OverrideMap, Depth25DFrame>>()
/** Borrow one query adapter for immutable scene/overrides. Weak keys release old
 * frames with their caller; flat scenes allocate nothing and preserve old math. */
export function depth25dFrame(scene: ChronoScene, overrides: OverrideMap): Depth25DFrame | null {
  if (!scene.composition?.depth25d?.enabled || scene.composition.depth25d.schemaVersion === 2) return null
  let byOverrides = frames.get(scene)
  if (!byOverrides) { byOverrides = new WeakMap(); frames.set(scene, byOverrides) }
  let frame = byOverrides.get(overrides)
  if (!frame) { frame = new Depth25DFrame(scene, overrides); byOverrides.set(overrides, frame) }
  return frame
}

const projections = new WeakSet<ChronoScene>()
const clippedPlanes = new WeakSet<Layer>()
/** Transient clip ownership cannot be undone by an animated hidden=false flag.
 * Source layers and JSON carry no additional renderer flags. */
export function isDepth25DClipped(layer: Layer): boolean { return clippedPlanes.has(layer) }
/** Stable far-to-near sibling ordering and plane clipping, on a transient
 * snapshot only. Sorting the flat list preserves each group/mask/effect scope;
 * there is no global interleaving of descendants from different composites.
 * Equal Z retains exact authored order. Camera controllers never paint. */
export function projectDepth25dScene(scene: ChronoScene, overrides: OverrideMap): ChronoScene {
  const frame = depth25dFrame(scene, overrides)
  if (!frame || projections.has(scene)) return scene
  const index = new LayerIndex(scene.layers), layers: Layer[] = [], visited = new Set<string>()
  const sorted = (siblings: readonly Layer[]) => siblings.slice().sort((a, b) => frame.depth(b) - frame.depth(a))
  const pending = sorted(index.roots).reverse()
  while (pending.length) {
    const layer = pending.pop()!
    if (visited.has(layer.id)) continue
    visited.add(layer.id)
    if (!layer.camera25d && frame.scale(layer) === null) {
      const clipped = { ...layer, hidden: true }; clippedPlanes.add(clipped); layers.push(clipped)
    } else layers.push(layer)
    const children = sorted(index.childrenOf(layer.id))
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i])
  }
  // Orphans keep their existing non-root semantics; no automatic reparenting.
  for (const layer of scene.layers) if (!visited.has(layer.id)) layers.push(layer)
  const result = { ...scene, layers }
  projections.add(result)
  return result
}
