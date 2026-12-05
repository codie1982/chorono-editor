import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { layerTransformMatrix } from '@/lib/geometry/layerTransformMatrix'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import type { Asset, ChronoScene, Layer, Timeline } from '@/lib/types'
import type { FractureMaskMap, FracturePattern, FracturePoint2D, FractureRegionGeneration, FractureSplineGuide, FractureVariableDistribution } from '@/lib/types/fracture'
import { FractureAppearanceCompiler } from './FractureAppearanceCompiler'
import {
  assertFractureAuthoredCandidateBudget, captureFractureAuthoredLineage, type FractureAuthoredLineageCapture,
} from './FractureAuthoredLineage'
import { DEFAULT_FRACTURE_GENERATION_BUDGETS } from './FractureGenerationHierarchyCompiler'
import { hashFractureRegionGeneration } from './FractureManifestHash'
import { prepareFractureMaskMap, type FractureMaskRaster } from './FractureMaskMap'
import { fractureMaskAssetRevision, normalizeFractureMaskMap } from './FractureMaskMapSettings'
import { splitFractureRegionByOpenPath } from './FractureOpenSplineCut'
import { generateFracturePattern } from './FracturePatternGenerator'
import { normalizeFracturePattern } from './FracturePatternSettings'
import { FractureSourceRegionCompiler } from './FractureSourceRegionCompiler'
import { buildFractureSplineCutManifest } from './FractureSplineCutManifest'
import { normalizeFractureSplineGuide, prepareFractureSplinePolyline, type FractureSplineGuideSnapshot } from './FractureSplineGuide'
import {
  FRACTURE_MIN_SITE_COUNT, FractureVariableSeedSampler, measureFractureDistribution, normalizeFractureVariableDistribution,
  type FractureDistributionDiagnostics, type FractureDistributionSnapshot, type FractureLocalToComposition,
} from './FractureVariableDistribution'
import { DEFAULT_FRACTURE_MINIMUM_AREA_RATIO, VoronoiRegionFractureGenerator } from './VoronoiRegionFractureGenerator'

export interface FractureGeometrySettings {
  readonly sourceLayerId: string
  readonly seed: number
  readonly fragmentCount: number
  readonly minimumAreaRatio?: number
  readonly distribution?: { readonly kind: 'uniform' } | FractureVariableDistribution
  readonly splineGuide?: FractureSplineGuide
  readonly pattern?: FracturePattern
  readonly maskMap?: FractureMaskMap
}

type GeometryStrategyOptions = Pick<FractureGeometrySettings, 'splineGuide' | 'pattern' | 'maskMap'>
type NormalizedSettings = Omit<Required<FractureGeometrySettings>, 'distribution' | keyof GeometryStrategyOptions> &
  GeometryStrategyOptions & { readonly distribution?: ReturnType<typeof normalizeFractureVariableDistribution> }

export interface FractureGeometryPreview {
  readonly settings: Readonly<NormalizedSettings>
  readonly sourceFingerprint: string
  readonly generation: FractureRegionGeneration
  readonly distributionDiagnostics?: FractureDistributionDiagnostics
  readonly splineGuidePreview?: FractureSplineGuideSnapshot
  /** Detached crack paths in composition pixels for editor inspection. */
  readonly maskCrackPreview?: readonly (readonly FracturePoint2D[])[]
  readonly lineageCapture?: FractureAuthoredLineageCapture
}

type FractureGeometryScene = Pick<ChronoScene, 'layers' | 'assets'> &
  Partial<Pick<ChronoScene, 'timelines' | 'editorGuides' | 'physics'>> & FractureSourceSnapshots

interface FractureSourceSnapshots {
  readonly sourceImageIdentity?: string
  readonly distributionSnapshot?: FractureDistributionSnapshot
  readonly splineGuideSnapshot?: FractureSplineGuideSnapshot
  readonly patternCenterLocal?: FracturePoint2D
  readonly maskAssetRevision?: string
  readonly lineageCapture?: FractureAuthoredLineageCapture
}

/** Build a minimal cloneable worker input without retaining the live scene.
 * Capture the source, its ancestor chain, the selected appearance asset and
 * the guides and lightweight lineage admission needed by the active profile. */
export function fractureGeometrySourceInput(scene: FractureGeometryScene,
  settings: FractureGeometrySettings,
): Pick<ChronoScene, 'layers' | 'assets'> & FractureSourceSnapshots {
  const layers = new LayerIndex(scene.layers)
  const source = layers.get(settings.sourceLayerId)
  if (!source) throw new Error('Choose a fracture source layer.')
  const lineageCapture = scene.physics
    ? captureFractureAuthoredLineage(scene.physics.fractureGenerations ?? [], source.id) : scene.lineageCapture
  assertStaticSource(source, scene.timelines ?? [])
  if (layers.childrenOf(source.id).length) throw new Error('Choose a fracture source without attached child layers.')
  if (scene.layers.some(layer => layer.masks?.some(mask => mask.maskLayerId === source.id) || layer.repeater?.sourceLayerId === source.id))
    throw new Error('Choose a fracture source that is independent of mask and repeater rendering.')
  const chain = [source]
  const visited = new Set([source.id])
  let parentId = source.parentId
  while (parentId) {
    const parent = layers.get(parentId)
    if (!parent || visited.has(parentId)) throw new Error('The fracture source has an invalid parent hierarchy.')
    if (parent.hidden || parent.locked || parent.frozen || parent.instanceOf)
      throw new Error('Show and unlock the fracture source hierarchy to continue.')
    chain.push(parent)
    visited.add(parentId)
    parentId = parent.parentId
  }
  const textureId = source.image?.assetId ?? source.mesh2d?.appearance?.textureAssetId
  const texture = textureId ? scene.assets.find(asset => asset.id === textureId) : undefined
  if (textureId && (!texture || texture.type !== 'image')) throw new Error('Relink the fracture source image before previewing.')
  const { splineGuide, distribution: variable, pattern, maskMap } = normalizeSettings(settings)
  const distributionSnapshot = variable && (!scene.timelines && !scene.editorGuides && scene.distributionSnapshot
    ? scene.distributionSnapshot : captureDistribution(scene, chain, variable))
  if (splineGuide?.mode === 'density' && !variable) throw new Error('Choose Variable distribution for a Spline density guide.')
  if ((splineGuide || maskMap) && chain.slice(1).some(layer => hasAnimatedPlacement(layer, scene.timelines ?? []))) {
    throw new Error((maskMap ? 'Mask Map' : 'Spline-guided fracture') + ' requires static source and ancestor transforms.')
  }
  const splineGuideSnapshot = splineGuide && (!scene.timelines && !scene.editorGuides && scene.splineGuideSnapshot
    ? scene.splineGuideSnapshot : captureFractureSplineGuide(scene, splineGuide))
  const patternCenterLocal = pattern?.kind === 'glass' && pattern.center && (!scene.timelines && !scene.editorGuides && scene.patternCenterLocal
    ? scene.patternCenterLocal : captureGlassCenter(scene, chain, pattern.center.helperId))
  const maskAssetRevision = maskMap && (!scene.timelines && scene.maskAssetRevision
    ? scene.maskAssetRevision : fractureMaskAssetRevision(scene.assets, maskMap.assetId))
  return {
    layers: chain,
    assets: texture ? [{ id: texture.id, name: '', type: texture.type, width: texture.width, height: texture.height, url: '' }] : [],
    sourceImageIdentity: texture ? scene.sourceImageIdentity ?? imageIdentity(texture) : undefined,
    ...(distributionSnapshot ? { distributionSnapshot } : {}),
    ...(splineGuideSnapshot ? { splineGuideSnapshot } : {}),
    ...(patternCenterLocal ? { patternCenterLocal } : {}),
    ...(maskAssetRevision ? { maskAssetRevision } : {}),
    ...(lineageCapture ? { lineageCapture } : {}),
  }
}

/** Return a portable source and placement fingerprint without compiling mesh
 * topology or running Voronoi. Unrelated source objects never contribute. */
export function fractureGeometrySourceFingerprint(scene: FractureGeometryScene, settings: FractureGeometrySettings): string {
  return fingerprint(fractureGeometrySourceInput(scene, settings))
}

/** Build a deterministic static generation in the selected layer's local
 * composition pixels. The caller owns this detached portable manifest until
 * Apply. The scene, Timeline and physics ownership remain untouched. */
export function prepareFractureGeometry(scene: FractureGeometryScene, settings: FractureGeometrySettings,
  maskRaster?: FractureMaskRaster): FractureGeometryPreview {
  const input = fractureGeometrySourceInput(scene, settings)
  const source = input.layers[0]
  const normalized = normalizeSettings(settings)
  const sourceFingerprint = fingerprint(input)
  const generationId = 'fracture-' + hashCanonicalRecords('fracture-geometry-preview-v1', [
    sourceFingerprint, canonicalJson(normalized),
  ])
  const sourceRegion = new FractureSourceRegionCompiler().compile(source)
  if (sourceRegion.geometry.topology.triangleIndices.length / 3 > DEFAULT_FRACTURE_GENERATION_BUDGETS.maxTriangles)
    throw new RangeError('The fracture source exceeds the triangle budget.')
  new FractureAppearanceCompiler().snapshot(input, source)
  const { distribution: variable, splineGuide: spline, pattern, maskMap } = normalized
  const sampledSpline = input.splineGuideSnapshot
  const variableSampler = variable && input.distributionSnapshot
    ? new FractureVariableSeedSampler(sourceRegion, variable, input.distributionSnapshot, normalized.seed,
      spline && sampledSpline ? { profile: spline, points: sampledSpline.points } : undefined)
    : undefined
  const count = variableSampler?.count(normalized.fragmentCount)
  const request = {
    generationId,
    sourceOwnerId: source.id,
    sourceRegion,
    fragmentCount: count?.siteCount ?? normalized.fragmentCount,
    seed: normalized.seed,
    minimumAreaRatio: normalized.minimumAreaRatio,
    geometryAuthoring: { schemaVersion: 1 as const, sourceFingerprint, minimumAreaRatio: normalized.minimumAreaRatio,
      ...(variable ? { distribution: variable } : {}), ...(spline ? { splineGuide: spline } : {}),
      ...(pattern ? { pattern } : {}) },
    variableSampler,
  }
  const toSource = spline?.mode === 'cut' ? authoredWorldMatrix(input.layers).invert() : undefined
  let generation: FractureRegionGeneration
  let maskCrackPreview: FractureGeometryPreview['maskCrackPreview']
  if (maskMap && input.maskAssetRevision) {
    const mask = prepareFractureMaskMap({ ...request, maskMap, assetRevision: input.maskAssetRevision, raster: maskRaster })
    const toComposition = authoredWorldMatrix(input.layers)
    maskCrackPreview = mask.paths.map(path => path.map(point => toComposition.applyToPoint(point)))
    generation = mask.generation
  } else if (pattern) generation = generateFracturePattern({ ...request, pattern, centerLocal: input.patternCenterLocal })
  else if (toSource && sampledSpline) {
    const points = sampledSpline.points.map(point => toSource.applyToPoint(point))
    generation = buildFractureSplineCutManifest({ ...request, components: splitFractureRegionByOpenPath(sourceRegion, points, generationId) })
  } else generation = new VoronoiRegionFractureGenerator().generate(request)
  const { lineageCapture } = input
  if (lineageCapture) generation = withAuthoredLineage(generation, lineageCapture)
  assertFractureAuthoredCandidateBudget(generation, lineageCapture)
  const diagnostics = variable && count
    ? measureFractureDistribution(variable, count, sourceRegion.areaPx2, generation.fragments)
    : undefined
  return Object.freeze({ settings: Object.freeze(normalized), sourceFingerprint, generation,
    ...(diagnostics ? { distributionDiagnostics: diagnostics } : {}), ...(sampledSpline ? { splineGuidePreview: sampledSpline } : {}),
    ...(maskCrackPreview ? { maskCrackPreview } : {}),
    ...(lineageCapture ? { lineageCapture } : {}) })
}

/** Attach the validated parent identity to any geometry strategy's output.
 * Region generation preserves its local geometry, UVs and piece ownership. */
function withAuthoredLineage(generation: FractureRegionGeneration, capture: FractureAuthoredLineageCapture): FractureRegionGeneration {
  const { topologyHash: _rootHash, geometryAuthoring, ...realized } = generation
  if (!geometryAuthoring) throw new Error('Fracture generation has no geometry authoring provenance.')
  const manifest = { ...realized, generationIndex: capture.generationIndex,
    geometryAuthoring: Object.freeze({ ...geometryAuthoring, lineage: capture.lineage }) }
  return Object.freeze({ ...manifest, topologyHash: hashFractureRegionGeneration(manifest) })
}

/** Compare normalized tool settings without sampling geometry or consulting the document. */
export function sameFractureGeometrySettings(left: FractureGeometrySettings, right: FractureGeometrySettings): boolean {
  try { return canonicalJson(normalizeSettings(left)) === canonicalJson(normalizeSettings(right)) }
  catch { return false }
}

/** A stale or unsupported document/input never qualifies for Apply or owns
 * the viewport overlay. Equivalent omitted/default ratios compare equally. */
export function isCurrentFractureGeometry(scene: FractureGeometryScene, settings: FractureGeometrySettings, preview: FractureGeometryPreview): boolean {
  try {
    return sameFractureGeometrySettings(settings, preview.settings)
      && fractureGeometrySourceFingerprint(scene, settings) === preview.sourceFingerprint
  } catch {
    return false
  }
}

/** Expose candidate types while leaving specific source diagnostics to Preview. */
export function isFractureGeometrySourceCandidate(layer: Layer): boolean {
  return layer.type === 'shape' || layer.type === 'spline' || layer.type === 'mesh2d' || layer.type === 'image'
}

/** Keep preparation aligned with visible static source geometry and protect
 * any existing depiction or ownership that this operation cannot transfer. */
function assertStaticSource(source: Layer, timelines: readonly Timeline[]): void {
  if (!isFractureGeometrySourceCandidate(source)) throw new Error('Choose a shape, closed spline, Mesh2D or image.')
  if (source.hidden || source.locked || source.frozen || source.instanceOf)
    throw new Error('Show and unlock an independent fracture source to continue.')
  if (source.depth25d?.z || source.depth25d?.tiltXDeg || source.depth25d?.tiltYDeg
    || source.motionPath || source.followPath || source.surfaceInk2d || source.surfaceMask2d?.enabled
    || source.pivotLink2d || source.twoBoneIK2d || source.strand2d || source.footContact2d
    || source.mesh2d?.skin || source.mesh2d?.dynamicMasks?.length || source.mesh2d?.spatial || source.mesh2d?.spatialOperations?.length
    || source.modifierStack?.modifiers.some(modifier => modifier.enabled)
    || Object.keys(source.paramBindings ?? {}).length || Object.keys(source.propertyExpressions?.fields ?? {}).length
    || timelines.some(timeline => timeline.tracks.some(track =>
      track.keyframes.length && track.target.startsWith('layers.' + source.id + '.')))) {
    throw new Error('Fracture geometry requires a static 2D source. Use an independent geometry snapshot.')
  }
  const stroke = source.style?.stroke
  if (stroke && stroke.type !== 'none' && stroke.width > 0 && (stroke.opacity ?? 100) > 0
    && (source.type !== 'mesh2d' || source.mesh2d?.boundaryRings?.length))
    throw new Error('Fracture geometry preserves fills and textures. Remove the source outline before previewing.')
  if (Object.values(source.spline?.subShapes ?? {}).some(object => object.paint))
    throw new Error('Use shared solid paint on the spline before previewing its fracture.')
}

/** Fingerprint fields used by preparation or publication. Asset URLs supply
 * relink identity without moving runtime resource objects into the worker. */
function fingerprint(input: FractureGeometryScene): string {
  const [source, ...parents] = input.layers
  return hashCanonicalRecords('fracture-geometry-source-v1', [
    canonicalJson(source),
    canonicalJson(parents.map(parent => ({ id: parent.id, parentId: parent.parentId, transform: parent.transform }))),
    canonicalJson(input.assets),
    input.sourceImageIdentity ?? '',
    ...(input.distributionSnapshot ? [canonicalJson(input.distributionSnapshot)] : []),
    ...(input.splineGuideSnapshot ? [canonicalJson(input.splineGuideSnapshot)] : []),
    ...(input.patternCenterLocal ? [canonicalJson(input.patternCenterLocal)] : []),
    ...(input.maskAssetRevision ? ['mask:' + input.maskAssetRevision] : []),
    ...(input.lineageCapture ? [canonicalJson(input.lineageCapture)] : []),
  ])
}

/** Keep explicit and omitted Uniform equivalent to the saved legacy settings. */
function normalizeSettings(settings: FractureGeometrySettings): NormalizedSettings {
  const { sourceLayerId, seed, fragmentCount, minimumAreaRatio = DEFAULT_FRACTURE_MINIMUM_AREA_RATIO } = settings
  const maskMap = settings.maskMap ? normalizeFractureMaskMap(settings.maskMap) : undefined
  const pattern = !maskMap && settings.pattern ? normalizeFracturePattern(settings.pattern) : undefined
  const spline = !maskMap && !pattern && settings.splineGuide ? normalizeFractureSplineGuide(settings.splineGuide) : undefined
  const variable = !maskMap && !pattern && spline?.mode !== 'cut' && settings.distribution?.kind === 'variable'
    ? normalizeFractureVariableDistribution(settings.distribution) : undefined
  // Target-size mode estimates its count from the source, so the remembered
  // manual slider must not affect identity or stale checks.
  const count = maskMap || pattern || spline?.mode === 'cut' || variable?.sizing === 'targetSize' ? FRACTURE_MIN_SITE_COUNT : fragmentCount
  const activeSeed = maskMap || spline?.mode === 'cut' || (pattern && pattern.kind !== 'wood') ? 0 : seed
  return { sourceLayerId, seed: activeSeed, fragmentCount: count, minimumAreaRatio,
    ...(variable ? { distribution: variable } : {}),
    ...(spline ? { splineGuide: spline } : {}), ...(pattern ? { pattern } : {}), ...(maskMap ? { maskMap } : {}) }
}

/** Read one opened Spline contour and its authored affine in composition
 * pixels. Hidden guide layers participate intentionally. Animated or modified
 * path geometry is diagnosed so the displayed and sampled paths can agree. */
export function captureFractureSplineGuide(scene: FractureGeometryScene, guide: FractureSplineGuide): FractureSplineGuideSnapshot {
  const layers = new LayerIndex(scene.layers)
  const layer = layers.get(guide.layerId)
  if (layer?.type !== 'spline' || !layer.spline || layer.instanceOf) throw new Error('Choose an independent Spline guide.')
  const timelines = scene.timelines ?? []
  const prefix = 'layers.' + layer.id + '.spline'
  if (layer.modifierStack?.modifiers.some(item => item.enabled)
    || Object.keys(layer.paramBindings ?? {}).some(path => path.startsWith('spline'))
    || Object.keys(layer.propertyExpressions?.fields ?? {}).some(path => path.startsWith('spline'))
    || timelines.some(timeline => timeline.tracks.some(track => track.keyframes.length && track.target.startsWith(prefix)))) {
    throw new Error('Choose an authored Spline guide without active geometry drivers.')
  }
  const chain: Layer[] = []
  const visited = new Set<string>()
  let current: Layer | undefined = layer
  while (current) {
    if (visited.has(current.id)) throw new Error('The Spline guide has an invalid parent hierarchy.')
    if (hasAnimatedPlacement(current, timelines)) throw new Error('The Spline guide requires static transforms.')
    visited.add(current.id)
    chain.push(current)
    const parent: Layer | undefined = current.parentId ? layers.get(current.parentId) : undefined
    if (current.parentId && !parent) throw new Error('The Spline guide parent is missing.')
    current = parent
  }
  return prepareFractureSplinePolyline(layer.spline, authoredWorldMatrix(chain), guide)
}

/** Compose the authored anchored transforms in source-to-root order. */
function authoredWorldMatrix(chain: readonly Layer[]): Matrix2D {
  return chain.reduce((matrix, layer) => layerTransformMatrix(layer.transform).multiply(matrix), Matrix2D.identity())
}

/** Convert the selected composition-space Point to the source's local plane.
 * Capture just the coordinates used by the radial pattern so moving unrelated
 * helpers only changes their own editor state. */
function captureGlassCenter(scene: FractureGeometryScene, chain: readonly Layer[], helperId: string): FracturePoint2D {
  if (chain.slice(1).some(layer => hasAnimatedPlacement(layer, scene.timelines ?? []))) {
    throw new Error('A Glass Point center requires static source and ancestor transforms.')
  }
  const helper = scene.editorGuides?.helpers?.find(item => item.id === helperId && item.kind === 'point')
  const point = helper?.points[0]
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error('Choose an existing Point helper for the Glass center.')
  return authoredWorldMatrix(chain).invert().applyToPoint(point)
}

/** Snapshot static authored placement using the established anchored affine.
 * Only a referenced Point identity and its XY coordinates affect the field. */
function captureDistribution(scene: FractureGeometryScene, chain: readonly Layer[],
  distribution: ReturnType<typeof normalizeFractureVariableDistribution>,
): FractureDistributionSnapshot {
  if (distribution.guides.length && chain.slice(1).some(layer => hasAnimatedPlacement(layer, scene.timelines ?? []))) {
    throw new Error('Point-guided fracture requires static source and ancestor transforms.')
  }
  const world = authoredWorldMatrix(chain)
  const localToComposition: FractureLocalToComposition = [world.a, world.b, world.c, world.d, world.e, world.f]
  if (!localToComposition.every(Number.isFinite) || (distribution.guides.length && Math.abs(world.determinant()) < 1e-9)) {
    throw new Error('Point-guided fracture requires a finite and invertible source transform.')
  }
  const authored = new Map(scene.editorGuides?.helpers?.map(helper => [helper.id, helper]))
  const guides = distribution.guides.map(({ helperId }) => {
    const helper = authored.get(helperId)
    const point = helper?.points[0]
    if (helper?.kind !== 'point' || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      throw new Error(`Point helper ${helperId} is missing or invalid. Unbind it or choose a scene Point.`)
    }
    return { helperId, center: { x: point.x, y: point.y } }
  })
  return { localToComposition, guides }
}

/** A live ancestor could move a composition Point relative to the source. */
function hasAnimatedPlacement(layer: Layer, timelines: readonly Timeline[]): boolean {
  const transformField = (path: string) => path === 'transform' || path.startsWith('transform.')
  return !!(layer.motionPath || layer.followPath || layer.pivotLink2d || layer.twoBoneIK2d || layer.strand2d || layer.footContact2d
    || Object.keys(layer.paramBindings ?? {}).some(transformField)
    || Object.keys(layer.propertyExpressions?.fields ?? {}).some(transformField)
    || timelines.some(timeline => timeline.tracks.some(track => {
      const prefix = 'layers.' + layer.id + '.'
      return track.keyframes.length && track.target.startsWith(prefix) && transformField(track.target.slice(prefix.length))
    })))
}

/** Hash a relink identity without copying source bytes or runtime URLs into
 * the worker payload. Image fragments keep their portable id binding. */
function imageIdentity(asset: Asset): string {
  return hashCanonicalRecords('fracture-image-link-v1', [canonicalJson(asset.storage?.uri ?? asset.storage?.blobId ?? asset.url)])
}
