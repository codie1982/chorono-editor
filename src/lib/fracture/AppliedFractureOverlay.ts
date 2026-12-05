import type { MeshDeformationBindings } from '@/lib/asset/meshDeformation'
import type { OverrideMap } from '@/lib/evaluator'
import { Mesh2DBoundaryRingExtractor } from '@/lib/geometry/mesh2d'
import { createLayerWorldMatrixResolver } from '@/lib/geometry/resolveLayerWorldMatrix'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { resolveMesh2DDeformation } from '@/lib/mesh2d'
import { materializeRenderScene } from '@/lib/render/materializeOverrides'
import { LayerDrawVisibility } from '@/lib/render/visibility/LayerDrawVisibility'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import type { ChronoScene, Layer } from '@/lib/types'
import type { FracturePoint2D } from '@/lib/types/fracture'
import type { Mesh2DGeometry } from '@/lib/types/mesh2d'

type Triangle = readonly [FracturePoint2D, FracturePoint2D, FracturePoint2D]

export interface AppliedFractureOverlayPart {
  readonly id: string
  readonly generationId: string
  /** Current silhouette rings in composition pixels, rendered together with even-odd fill. */
  readonly rings: readonly (readonly FracturePoint2D[])[]
  /** Actual rendered triangles in composition pixels. Empty when the caller omits topology. */
  readonly triangles: readonly Triangle[]
  readonly color: string
}

interface AppliedOverlayOptions {
  readonly meshDeformations?: MeshDeformationBindings
  readonly includeTriangles?: boolean
}

const boundaryExtractor = new Mesh2DBoundaryRingExtractor()
// Rest topology is immutable. Cache only its indices, never evaluated positions or whole frames.
const boundaryIndices = new WeakMap<Mesh2DGeometry, readonly (readonly number[])[] | null>()

/**
 * Color an editor-only fragment by portable identity. Static generations can
 * pass the original manifest ordinal for well-separated hues. The ordinal
 * is independent of layer order, selection, visibility and viewport filtering.
 * A bonded component uses one stable hue with a fragment-specific lightness.
 */
export function fractureFragmentColor(
  generationId: string,
  fragmentId: string,
  componentId?: string,
  manifestOrdinal?: number,
): string {
  const fragmentHash = paletteHash([generationId, fragmentId])
  const familyHue = paletteHash(componentId === undefined ? [generationId] : [generationId, componentId]) % 360
  const hue = componentId !== undefined ? familyHue
    : (familyHue + (manifestOrdinal === undefined ? fragmentHash % 360 : manifestOrdinal * 137.508)) % 360
  const lightness = componentId === undefined ? 69 : 52 + (fragmentHash % 241) / 10
  return `hsl(${hue.toFixed(3)} 88% ${lightness}%)`
}

/**
 * Resolve editor inspection for independently applied fracture manifests in a
 * displayed Flat 2D scene. Geometry comes from real, currently drawn Mesh2D
 * layers so point edits, modifiers, transforms and compatible deformation
 * clips remain aligned. Missing, out-of-scope or invalid parts are omitted.
 * Clip playback follows the same source fallback as the Mesh2D renderer.
 *
 * Only identity and original palette order are borrowed from the manifest.
 * Scene, overrides, material, UVs and clip buffers are never mutated. The
 * detached output is owned by the current inspection frame, outside history
 * and render/export state. Temporary geometry Preview and old physics records
 * have separate view paths.
 */
export function resolveAppliedFractureOverlay(
  scene: ChronoScene,
  timeMs: number,
  overrides?: OverrideMap,
  options: AppliedOverlayOptions = {},
): readonly AppliedFractureOverlayPart[] {
  const manifestParts = new Map<string, { readonly generationId: string; readonly ordinal: number }>()
  for (const generation of scene.physics?.fractureGenerations ?? []) {
    if (generation.schemaVersion !== 2 || !generation.geometryAuthoring) continue
    generation.fragments.forEach((fragment, ordinal) => manifestParts.set(fragment.id, {
      generationId: generation.generationId,
      ordinal,
    }))
  }
  if (!manifestParts.size) return []

  const frame = overrides ?? evaluateSceneFrame(scene, timeMs).overrides
  const evaluated = materializeRenderScene(scene, frame)
  const layers = new LayerIndex(evaluated.layers)
  const visibility = new LayerDrawVisibility(evaluated.layers, timeMs, layers)
  const matrixFor = createLayerWorldMatrixResolver(evaluated, timeMs, frame, layers)
  const visible = new Map<string, boolean>()
  return evaluated.layers.flatMap(layer => {
    const part = manifestParts.get(layer.id)
    if (!part || layer.type !== 'mesh2d' || !layer.mesh2d || !isVisible(layer, layers, visibility, visible)) return []
    const geometry = layer.mesh2d.geometry
    const indices = ringsFor(geometry)
    if (!indices) return []
    const matrix = matrixFor(layer)
    if (Math.abs(matrix.determinant()) < 1e-9) return []
    const assetId = layer.mesh2d.deformation?.assetId
    const clip = assetId ? options.meshDeformations?.get(assetId) : undefined
    const positions = resolveMesh2DDeformation(layer, clip, timeMs).positions ?? geometry.positions
    const points = Array.from({ length: positions.length / 2 }, (_, index) =>
      matrix.applyToPoint({ x: positions[2 * index], y: positions[2 * index + 1] }))
    const triangleIndices = geometry.topology.triangleIndices
    return [{
      id: layer.id,
      generationId: part.generationId,
      rings: indices.map(ring => ring.map(index => points[index])),
      triangles: options.includeTriangles ? trianglesFor(triangleIndices, points) : [],
      color: fractureFragmentColor(part.generationId, layer.id, undefined, part.ordinal),
    }]
  })
}

/** An ancestor must be part of the same composed draw; cycles/orphans are not standalone roots. */
function isVisible(layer: Layer, layers: LayerIndex, visibility: LayerDrawVisibility, cache: Map<string, boolean>): boolean {
  const path = new Set<string>()
  let current: Layer | undefined = layer
  let result = false
  while (current && !path.has(current.id)) {
    const previous = cache.get(current.id)
    if (previous !== undefined) { result = previous; break }
    path.add(current.id)
    if ((current.opacity ?? 1) <= 0) break
    if (!current.parentId) { result = visibility.root(current); break }
    if (!visibility.sceneChild(current)) break
    current = layers.get(current.parentId)
  }
  path.forEach(id => cache.set(id, result))
  return result
}

/** Extract one rest mesh signature; skip an invalid boundary rather than painting fabricated rings. */
function ringsFor(geometry: Mesh2DGeometry): readonly (readonly number[])[] | null {
  const known = boundaryIndices.get(geometry)
  if (known !== undefined) return known
  let rings: readonly (readonly number[])[] | null = null
  try { rings = boundaryExtractor.extract(geometry).map(ring => ring.vertexIndices) }
  catch { /* No reliable closed outline for this edited topology. */ }
  boundaryIndices.set(geometry, rings)
  return rings
}

/** Borrow transformed points from this frame and retain native mesh triangle ordering. */
function trianglesFor(indices: readonly number[], points: readonly FracturePoint2D[]): readonly Triangle[] {
  const triangles: Triangle[] = []
  for (let start = 0; start < indices.length; start += 3) {
    triangles.push([points[indices[start]], points[indices[start + 1]], points[indices[start + 2]]])
  }
  return triangles
}

/** JSON encoding protects the canonical hash scope separator from arbitrary persisted IDs. */
function paletteHash(identity: readonly string[]): number {
  return Number.parseInt(hashCanonicalRecords('fracture-inspection-palette-v1', [canonicalJson(identity)]).slice(0, 8), 16)
}
