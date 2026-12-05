import { resolveMesh2DTexturePlacement } from '@/lib/mesh2d/Mesh2DTextureMapping'
import type { FractureMaskMap, FracturePoint2D, FractureRegionGeneration } from '@/lib/types/fracture'
import { traceFractureMask } from './FractureMaskTrace'
import { splitFractureRegionByCrackPaths } from './FractureOpenSplineCut'
import { buildFractureRegionPartitionManifest } from './FractureRegionPartitionManifest'
import type { FractureSourceRegion } from './FractureSourceRegionCompiler'
import { FRACTURE_MAX_SITE_COUNT } from './FractureVariableDistribution'

/** Detached sRGB RGBA8 readback for one designated image asset revision.
 * The preview job owns these bytes until worker preparation finishes. */
export interface FractureMaskRaster {
  readonly assetRevision: string
  readonly width: number
  readonly height: number
  readonly rgba: Uint8ClampedArray | Uint8Array
}

/** Trace the readback, map its vertices from image pixels using the existing
 * UV placement affine, and partition the selected geometry. This is a planar
 * projection over the selected local bounds. The visual material retains its
 * original per-face UVs. Raster bytes and traced paths stay out of source. */
export function prepareFractureMaskMap(input: {
  readonly generationId: string
  readonly sourceOwnerId: string
  readonly sourceRegion: FractureSourceRegion
  readonly maskMap: FractureMaskMap
  readonly assetRevision: string
  readonly geometryAuthoring: NonNullable<FractureRegionGeneration['geometryAuthoring']>
  readonly raster?: FractureMaskRaster
}): { generation: FractureRegionGeneration; paths: readonly (readonly FracturePoint2D[])[] } {
  const { raster, sourceRegion, maskMap, assetRevision } = input
  if (!raster || raster.assetRevision !== assetRevision) throw new Error('The Mask Map image changed. Read its current raster and preview again.')
  const trace = traceFractureMask(raster, maskMap)
  const { minX, minY, maxX, maxY } = sourceRegion.boundsPx
  const geometry = { ...sourceRegion.geometry, textureReferenceBounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY } }
  const placement = resolveMesh2DTexturePlacement(geometry, raster.width, raster.height, maskMap.transform)
  if (!placement) throw new Error('Mask Map placement is singular. Increase the scale or select a wider source.')
  const paths = trace.map(path => path.map(point => placement.sourceToLocal.applyToPoint(point)))
  const { generationId, sourceOwnerId, geometryAuthoring } = input
  const components = splitFractureRegionByCrackPaths(sourceRegion, paths, generationId)
  if (components.length > FRACTURE_MAX_SITE_COUNT) throw new RangeError('Mask Map exceeds the 100 connected-piece budget.')
  const generation = buildFractureRegionPartitionManifest({
    generationId, sourceOwnerId, sourceRegion, seed: 0,
    geometryAuthoring: { ...geometryAuthoring, maskMap: { ...maskMap, assetRevision } },
    algorithm: { id: 'mask-map-region', version: '1', compilerVersion: 1 },
    cells: components.map(component => ({ components: [component] })),
  })
  return { generation, paths }
}
