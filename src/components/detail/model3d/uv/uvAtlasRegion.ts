import polygonClipping from 'polygon-clipping'
import type { ModelUvChannel, UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import { clipTextureRect, type ScreenPoint } from '@/lib/model3d/texture/textureSurfaceProjection'
import type { UvComponentMode, UvTopology } from '@/lib/model3d/uv/uvTopology'
import { closedPolygonContains, polygonInRegion, regionContains, regionPolygon, segmentInRegion } from '@/lib/selection/regionGeometry'
import type { SelectionRegion } from '@/lib/selection/selectionGesture'
import { atlasX, atlasY, UNIT_UV_ATLAS_BOUNDS, uvAtlasRect } from './uvAtlasCoordinates'

/** Collect stable IDs from all UV geometry touched by the region. Region and
 * geometry share the SVG atlas space (Y down). An island counts once when any
 * member face is hit. UDIM queries clip geometry to the tile drawn by the SVG,
 * while repeat views are unbounded. Runs once on release with no source edits. */
export function uvAtlasRegionIds(region: SelectionRegion, topology: UvTopology, channel: ModelUvChannel,
  mode: UvComponentMode, [originU, originV]: UvPoint, repeat: boolean): Set<string> {
  const ids = new Set<string>()
  if (region.kind === 'lasso' && region.points.length < 3) return ids
  const point = ([u, v]: UvPoint) => ({ x: atlasX(u - originU), y: atlasY(v - originV) })
  const { x, y, width: w, height: h } = uvAtlasRect(UNIT_UV_ATLAS_BOUNDS)
  const tile = { kind: 'box', x, y, w, h } as const
  const tileBounds = [x, y, x + w, y + h] as const
  const insideTile = (p: ReturnType<typeof point>) => repeat || regionContains(tile, p)
  const polygon = regionPolygon(region)
  const byPair = ([x, y]: ScreenPoint) => ({ x, y })
  const byPoint = ({ x, y }: ReturnType<typeof point>): ScreenPoint => [x, y]
  const tileRing = regionPolygon(tile).map(byPoint)
  /** Seams carry several atlas segments for one edge ID. Check each visible use. */
  const edgeHit = (a: ReturnType<typeof point>, b: ReturnType<typeof point>) => {
    if (insideTile(a) && insideTile(b)) return segmentInRegion(a, b, region, 'touching', polygon)
    const clipped = clipTextureRect([byPoint(a), byPoint(b)], tileBounds)
    return clipped.some((p, index) => segmentInRegion(byPair(p), byPair(clipped[(index + 1) % clipped.length]), region, 'touching', polygon))
  }
  if (mode === 'point') {
    topology.points.forEach((_, id) => {
      const p = point(channel.points[id])
      if (insideTile(p) && (region.kind === 'lasso' ? closedPolygonContains(polygon, p) : regionContains(region, p))) ids.add(id)
    })
  } else if (mode === 'edge') {
    topology.edges.forEach(edge => {
      if (edge.uses.some(({ from, to }) => edgeHit(point(from.uv), point(to.uv)))) ids.add(edge.id)
    })
  } else {
    topology.faces.forEach(face => {
      const id = mode === 'island' ? topology.faceIsland.get(face.id) : face.id
      if (!id || ids.has(id)) return
      const corners = face.corners.map(({ uv }) => point(uv))
      if (corners.every(insideTile)) {
        if (polygonInRegion(corners, region, 'touching')) ids.add(id)
      } else if (corners.some((a, i) => edgeHit(a, corners[(i + 1) % corners.length]))) {
        ids.add(id)
      } else if (polygonInRegion(corners, tile, 'touching')) {
        // A region can be inside the visible area with no original edge hit.
        const clipped = polygonClipping.intersection([corners.map(byPoint)], [tileRing])
        if (clipped.some(([outer]) => polygonInRegion(outer.slice(0, -1).map(byPair), region, 'touching'))) ids.add(id)
      }
    })
  }
  return ids
}
