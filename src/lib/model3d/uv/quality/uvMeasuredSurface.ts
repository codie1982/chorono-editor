import type { UvPoint } from '../modelUvChannels'
import { affineUvPositions, assertUvResolution } from '../uvMetricSpace'
import type { UvPosition } from '../uvProjection'
import type { UvTopology } from '../uvTopology'
import type { UvLayoutTriangle } from '../validateUvLayout'
import { expectedUvWinding, uvFaceTriangles } from '../uvWinding'
import { measureUvTriangle, type UvTileMeasureIssue, type UvTriangleMeasures } from './uvMeasureTriangle'
import { uvPackTiles, type UvPackingSource } from '../pack/uvPackingSource'
import { BASE_UV_TILE, uvTileForPoints } from '../uvTiles'

export interface UvMeasuredTriangle extends UvTriangleMeasures {
  readonly layout: UvLayoutTriangle
}

export interface UvAreaTotals {
  readonly surfaceArea: number
  readonly uvArea: number
  readonly pixelArea: number
  readonly density: number | undefined
  readonly incompletePixels?: true
}

/** Measure a chart snapshot once from revision-bound source triangles. The
 * linear part of the world transform handles scale, including nonuniform
 * scale, without losing precision to arbitrarily large scene translations. */
export function measureUvSurface(topology: UvTopology, resolution: UvPoint, world?: readonly number[], packing?: UvPackingSource) {
  assertUvResolution(resolution)
  const transform = world ? affineUvPositions(world) : (point: UvPosition) => point
  const cachedPositions = new Map<string, UvPosition>()
  const winding = expectedUvWinding(topology)
  const tiles = uvPackTiles(packing, resolution)
  const tiled = tiles.size > 1
  const byFace = new Map<string, readonly UvMeasuredTriangle[]>()
  for (const face of Array.from(topology.faces.values())) {
    const positions = face.corners.map(corner => {
      let point = cachedPositions.get(corner.vertexId)
      if (!point) {
        point = transform(corner.position)
        cachedPositions.set(corner.vertexId, point)
      }
      return point
    })
    byFace.set(face.id, uvFaceTriangles(face).map((layout, index) => {
      const tile = tiled ? uvTileForPoints(layout.uv) : BASE_UV_TILE
      const dimensions = tile === undefined ? undefined : tiles.get(tile)
      const issue: UvTileMeasureIssue | undefined = tile === undefined ? 'triangle crosses a UDIM boundary'
        : dimensions === undefined ? 'unconfigured UDIM tile' : undefined
      return { layout, ...measureUvTriangle(layout, [positions[0], positions[index + 1], positions[index + 2]],
        dimensions, winding.get(face.id) ?? 1, issue) }
    }))
  }
  return byFace
}

/** Aggregate presented areas, with physical density derived from the total
 * matched pixel/surface area. Degenerate geometry and invalid UVs are reported
 * separately and omitted from the density ratio; collapsed UVs yield zero. */
export function uvAreaTotals(triangles: readonly UvMeasuredTriangle[]): UvAreaTotals {
  let surfaceArea = 0, uvArea = 0, pixelArea = 0, measuredSurface = 0, measuredPixels = 0
  let incompletePixels: true | undefined
  for (const value of triangles) {
    surfaceArea += value.surfaceArea
    uvArea += value.uvArea
    pixelArea += value.pixelArea
    if (value.issues.includes('triangle crosses a UDIM boundary') || value.issues.includes('unconfigured UDIM tile')) incompletePixels = true
    if (value.density !== undefined) {
      measuredSurface += value.surfaceArea
      measuredPixels += value.pixelArea
    }
  }
  return { surfaceArea, uvArea, pixelArea, density: measuredSurface ? Math.sqrt(measuredPixels / measuredSurface) : undefined,
    ...(incompletePixels ? { incompletePixels } : {}) }
}
