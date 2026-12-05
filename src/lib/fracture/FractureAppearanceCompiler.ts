import { Mesh2DTopologyHasher, Mesh2DTopologyValidator } from '@/lib/geometry/mesh2d'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { DEFAULT_MESH2D_TEXTURE_TRANSFORM } from '@/lib/mesh2d/Mesh2DTextureMapping'
import { pathFromPoints, type ChronoScene, type Layer } from '@/lib/types'
import type {
  FractureAppearanceSnapshot,
  FractureGeneration,
  FractureRegionFragmentGeometry,
  FractureRegionGeneration,
  FragmentGeometry,
} from '@/lib/types/fracture'
import type { Mesh2DData, Mesh2DTextureFit, Mesh2DTopology } from '@/lib/types/mesh2d'
import { FractureMesh2DClipper } from './FractureMesh2DClipper'
import { FractureSourceRegionCompiler } from './FractureSourceRegionCompiler'

export type FractureFragmentAppearance = Pick<Layer, 'type' | 'path' | 'mesh2d' | 'style'>
type RegionFragmentAppearance = Pick<Layer, 'style'> & { type: 'mesh2d'; mesh2d: Mesh2DData }

/**
 * Converts one supported convex source appearance into bake-owned fragments.
 *
 * Solid shapes remain editable path layers. Image layers become fixed-topology
 * Mesh2D fragments that reuse the existing texture renderer and keep normalized
 * UVs in the complete source-rectangle space. Convex Mesh2D sources clip their
 * existing render triangles and interpolate authored UVs. The compiler stores no decoded
 * media or mutable state; asset dimensions come from portable scene metadata.
 * Unsupported effects and missing metadata fail before simulation starts so a
 * bake cannot silently lose appearance.
 */
export class FractureAppearanceCompiler {
  constructor(
    private readonly topologyHasher = new Mesh2DTopologyHasher(),
    private readonly topologyValidator = new Mesh2DTopologyValidator(),
    private readonly sourceRegionCompiler = new FractureSourceRegionCompiler(),
    private readonly meshClipper = new FractureMesh2DClipper(),
  ) {}

  /** Validate and capture the supported source appearance without mutation. */
  snapshot(scene: Pick<ChronoScene, 'assets'>, source: Layer): FractureAppearanceSnapshot {
    this.assertCommonSource(source)
    if (source.type === 'shape' || source.type === 'spline' || (source.type === 'path' && source.path)) {
      if (source.type !== 'path') this.sourceRegionCompiler.compile(source)
      if (source.style?.fill?.type !== 'solid') {
        throw new Error('Fracture shape, spline or generated path source must use a solid fill.')
      }
      return Object.freeze({
        schemaVersion: 1,
        kind: 'solid',
        sourceLayerId: source.id,
        contentHash: hashCanonicalRecords('fracture-solid-appearance-v1', [canonicalJson({
          sourceType: source.type,
          ...(source.type === 'path' ? { path: source.path } : {}),
          style: source.style,
          blendMode: source.blendMode ?? 'source-over',
          opacity: source.opacity,
        })]),
      })
    }
    if (source.type === 'mesh2d' && source.mesh2d) {
      this.sourceRegionCompiler.compile(source)
      return Object.freeze({
        schemaVersion: 1,
        kind: 'mesh2d',
        sourceLayerId: source.id,
        contentHash: hashCanonicalRecords('fracture-mesh2d-appearance-v1', [canonicalJson({
          mesh2d: source.mesh2d,
          style: source.style,
          blendMode: source.blendMode ?? 'source-over',
          opacity: source.opacity,
        })]),
      })
    }
    if (source.type === 'image' && source.image && source.size) {
      const asset = scene.assets.find(candidate => candidate.id === source.image!.assetId)
      if (!asset) throw new Error('Fracture image asset is missing. Relink or import the image before Preview.')
      if (asset.type !== 'image') throw new Error('Fracture image source must reference a decoded image asset.')
      if (!Number.isFinite(asset.width) || !Number.isFinite(asset.height)
        || !asset.width || asset.width <= 0 || !asset.height || asset.height <= 0) {
        throw new Error('Fracture image asset needs positive persisted width and height metadata.')
      }
      const objectFit = source.image.objectFit ?? 'contain'
      if (!['fill', 'contain', 'cover', 'none'].includes(objectFit)) {
        throw new Error(`Unsupported fracture image fit: ${String(objectFit)}`)
      }
      return Object.freeze({
        schemaVersion: 1,
        kind: 'image',
        sourceLayerId: source.id,
        contentHash: hashCanonicalRecords('fracture-image-appearance-v1', [canonicalJson({
          image: source.image,
          size: source.size,
          asset: { id: asset.id, type: asset.type, width: asset.width, height: asset.height },
          blendMode: source.blendMode ?? 'source-over',
          opacity: source.opacity,
        })]),
        assetId: asset.id,
        assetWidth: asset.width,
        assetHeight: asset.height,
        objectFit,
      })
    }
    throw new Error('Fracture source must be a supported convex shape, spline, Mesh2D or image rectangle.')
  }

  /**
   * Build one generation's Mesh2D appearances from already clipped render geometry.
   * Solid, image and authored Mesh2D sources all use the same fixed-topology
   * fragment representation. Check source provenance once before materializing
   * independently usable appearance snapshots for each component.
   */
  createRegionFragmentAppearances(
    scene: Pick<ChronoScene, 'assets'>,
    source: Layer,
    generation: FractureRegionGeneration,
    snapshot: FractureAppearanceSnapshot,
  ): RegionFragmentAppearance[] {
    this.assertCurrentAppearance(scene, source, snapshot)
    return generation.fragments.map(fragment => this.regionFragmentAppearance(source, generation.generationId, fragment, snapshot))
  }

  /** Build a single region appearance for callers that already own a clip result. */
  createRegionFragmentAppearance(
    scene: Pick<ChronoScene, 'assets'>,
    source: Layer,
    generationId: string,
    fragment: FractureRegionFragmentGeometry,
    snapshot: FractureAppearanceSnapshot,
  ): FractureFragmentAppearance {
    this.assertCurrentAppearance(scene, source, snapshot)
    return this.regionFragmentAppearance(source, generationId, fragment, snapshot)
  }

  /** Materialize one clip result after checking its common source provenance. */
  private regionFragmentAppearance(
    source: Layer,
    generationId: string,
    fragment: FractureRegionFragmentGeometry,
    snapshot: FractureAppearanceSnapshot,
  ): RegionFragmentAppearance {
    const referenceBounds = snapshot.kind === 'image' && source.size
      ? { x: 0, y: 0, width: source.size.width, height: source.size.height }
      : fragment.geometry.textureReferenceBounds
    const mesh: Mesh2DData = {
      schemaVersion: 1,
      source: {
        kind: 'fractureFragment',
        sourceLayerId: source.id,
        generationId,
        fragmentId: fragment.id,
        sourceAppearanceHash: snapshot.contentHash,
        generatorVersion: 1,
      },
      geometry: {
        ...fragment.geometry,
        ...(referenceBounds ? { textureReferenceBounds: { ...referenceBounds } } : {}),
      },
      appearance: snapshot.kind === 'image'
        ? {
          schemaVersion: 1,
          kind: 'texture',
          textureAssetId: snapshot.assetId,
          sampling: 'linear',
          textureTransform: {
            ...DEFAULT_MESH2D_TEXTURE_TRANSFORM,
            fit: imageFitToMeshFit(snapshot.objectFit),
          },
        }
        : snapshot.kind === 'mesh2d' && source.type === 'mesh2d' && source.mesh2d?.appearance
          ? structuredClone(source.mesh2d.appearance)
          : { schemaVersion: 1, kind: 'solid', sampling: 'linear' },
    }
    const validation = this.topologyValidator.validate(mesh.geometry)
    if (!validation.valid) {
      throw new Error(`Fracture region fragment generated invalid Mesh2D topology: ${validation.diagnostics.map(item => item.code).join(', ')}`)
    }
    return {
      type: 'mesh2d',
      mesh2d: mesh,
      style: source.style ? structuredClone(source.style) : undefined,
    }
  }

  /**
   * Build portable appearance fields for one generated fragment.
   *
   * The supplied snapshot must still match the scene; a mismatch is treated as
   * stale preparation. Returned objects are detached from the source layer.
   */
  createFragmentAppearance(
    scene: Pick<ChronoScene, 'assets'>,
    source: Layer,
    generation: FractureGeneration,
    fragment: FragmentGeometry,
    snapshot: FractureAppearanceSnapshot,
  ): FractureFragmentAppearance {
    this.assertCurrentAppearance(scene, source, snapshot)
    if (snapshot.kind === 'solid') {
      return {
        type: 'path',
        path: pathFromPoints(fragment.polygon.map(point => [point.x, point.y])),
        style: source.style ? structuredClone(source.style) : undefined,
      }
    }
    if (snapshot.kind === 'mesh2d') {
      if (source.type !== 'mesh2d' || !source.mesh2d) {
        throw new Error('Fracture Mesh2D source geometry is missing.')
      }
      return {
        type: 'mesh2d',
        mesh2d: this.meshClipper.clip(
          source.mesh2d,
          source.id,
          generation.generationId,
          fragment,
          snapshot.contentHash,
        ),
        style: source.style ? structuredClone(source.style) : undefined,
      }
    }
    if (!source.size) throw new Error('Fracture image source size is missing.')
    return {
      type: 'mesh2d',
      mesh2d: this.createImageFragmentMesh(source, generation, fragment, snapshot),
    }
  }

  /** Revalidate a prepared appearance against the borrowed current source. */
  private assertCurrentAppearance(scene: Pick<ChronoScene, 'assets'>, source: Layer, snapshot: FractureAppearanceSnapshot): void {
    const current = this.snapshot(scene, source)
    if (current.kind !== snapshot.kind || current.sourceLayerId !== snapshot.sourceLayerId
      || current.contentHash !== snapshot.contentHash) {
      throw new Error('Fracture source appearance changed. Prepare a new fracture preview.')
    }
  }

  private createImageFragmentMesh(
    source: Layer,
    generation: FractureGeneration,
    fragment: FragmentGeometry,
    snapshot: Extract<FractureAppearanceSnapshot, { kind: 'image' }>,
  ): Mesh2DData {
    const width = source.size!.width
    const height = source.size!.height
    const vertexIds = fragment.polygon.map((_, index) => `${fragment.id}-vertex-${index}`)
    const triangleIndices: number[] = []
    for (let index = 1; index < fragment.polygon.length - 1; index++) {
      triangleIndices.push(0, index, index + 1)
    }
    const topologyWithoutHash: Omit<Mesh2DTopology, 'topologyHash'> = {
      schemaVersion: 1,
      vertexIds,
      triangleIndices,
    }
    const topology: Mesh2DTopology = {
      ...topologyWithoutHash,
      topologyHash: this.topologyHasher.hash(topologyWithoutHash),
    }
    const mesh: Mesh2DData = {
      schemaVersion: 1,
      source: {
        kind: 'fractureFragment',
        sourceLayerId: source.id,
        generationId: generation.generationId,
        fragmentId: fragment.id,
        sourceAppearanceHash: snapshot.contentHash,
        generatorVersion: 1,
      },
      geometry: {
        positions: fragment.polygon.flatMap(point => [point.x, point.y]),
        uvs: fragment.polygon.flatMap(point => [point.x / width, point.y / height]),
        topology,
        textureReferenceBounds: { x: 0, y: 0, width, height },
      },
      appearance: {
        schemaVersion: 1,
        kind: 'texture',
        textureAssetId: snapshot.assetId,
        sampling: 'linear',
        textureTransform: {
          ...DEFAULT_MESH2D_TEXTURE_TRANSFORM,
          fit: imageFitToMeshFit(snapshot.objectFit),
        },
      },
    }
    const validation = this.topologyValidator.validate(mesh.geometry)
    if (!validation.valid) {
      throw new Error(`Fracture fragment generated invalid Mesh2D topology: ${validation.diagnostics.map(item => item.code).join(', ')}`)
    }
    return mesh
  }

  private assertCommonSource(source: Layer): void {
    if (source.opacity !== 1) throw new Error('Fracture source must be fully opaque.')
    const hasLegacyEffects = !!source.effects && Object.values(source.effects).some(value => value !== undefined)
    const hasPluginEffects = source.effectsChain?.some(effect => effect.enabled) ?? false
    if (hasLegacyEffects || hasPluginEffects || source.masks?.length || source.motionBlur?.enabled) {
      throw new Error('Fracture source effects, masks and motion blur must be baked or removed before Preview.')
    }
  }
}

function imageFitToMeshFit(fit: Extract<FractureAppearanceSnapshot, { kind: 'image' }>['objectFit']): Mesh2DTextureFit {
  if (fit === 'fill') return 'stretch'
  if (fit === 'none') return 'original'
  return fit
}
