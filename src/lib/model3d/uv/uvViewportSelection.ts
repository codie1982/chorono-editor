import { distToSegmentSq } from '../../geometry/segmentDistance'
import type { SelectionContainMode } from '../../selection/canvasShapes'
import { closedPolygonContains, polygonInRegion, regionContains, regionPolygon, segmentInRegion } from '../../selection/regionGeometry'
import type { SelectionRegion } from '../../selection/selectionGesture'
import type { ModelUvScreenFace } from '../inspection/modelUvLayout'
import type { UvComponentMode, UvFace, UvTopology } from './uvTopology'

/** Use CSS-screen winding, where Y increases down. The projection adapter
 * has already excluded faces with corners outside the camera's depth range. */
export function frontFacingUvScreenFace(corners: ModelUvScreenFace['corners']): boolean {
  let twiceArea = 0
  for (let index = 0; index < corners.length; index++) {
    const a = corners[index], b = corners[(index + 1) % corners.length]
    twiceArea += a.x * b.y - b.x * a.y
  }
  return twiceArea < 0
}

/** Resolve a ray-picked face by source ID. Edge and point clicks use the
 * closest projected member within twelve CSS pixels. */
export function pickUvViewportComponent(topology: UvTopology, mode: UvComponentMode, faceId: string,
  projected: ModelUvScreenFace | undefined, x: number, y: number): string | undefined {
  const face = topology.faces.get(faceId)
  if (!face) return
  if (mode === 'face') return faceId
  if (mode === 'island') return topology.faceIsland.get(faceId)
  if (!projected || !uvScreenCornersMatchFace(face, projected.corners)) return
  let closest: string | undefined, distance = 12 * 12
  projected.corners.forEach((a, index) => {
    const b = projected.corners[(index + 1) % projected.corners.length]
    const d = mode === 'edge' ? distToSegmentSq(x, y, a.x, a.y, b.x, b.y).dSq : (x - a.x) ** 2 + (y - a.y) ** 2
    if (d > distance) return
    distance = d
    closest = mode === 'edge' ? face.edges[index] : face.corners[index].pointId
  })
  return closest
}

/** Resolve a rectangular, circular or lasso release against the active
 * mesh's front-facing projected topology. Window selection contains the
 * whole eligible component, including every projected member of an island.
 * Crossing selection accepts a hit on any member. Neither mode includes
 * degenerate, depth-clipped or back-facing faces. */
export function uvViewportComponentsInRegion(topology: UvTopology, mode: UvComponentMode, projected: readonly ModelUvScreenFace[],
  region: SelectionRegion, containment: SelectionContainMode): Set<string> {
  const result = new Set<string>(), outsideIslands = new Set<string>()
  const boundary = regionPolygon(region)
  if (region.kind === 'lasso' && boundary.length < 3) return result
  for (const { id, corners } of projected) {
    const face = topology.faces.get(id)
    if (!face || !uvScreenCornersMatchFace(face, corners) || !frontFacingUvScreenFace(corners)) continue
    if (mode === 'point') {
      for (let index = 0; index < corners.length; index++) {
        const corner = corners[index]
        if (region.kind === 'lasso' ? closedPolygonContains(boundary, corner) : regionContains(region, corner))
          result.add(face.corners[index].pointId)
      }
    } else if (mode === 'edge') {
      for (let index = 0; index < corners.length; index++) {
        const corner = corners[index]
        if (segmentInRegion(corner, corners[(index + 1) % corners.length], region, containment, boundary))
          result.add(face.edges[index])
      }
    } else {
      const component = mode === 'face' ? id : topology.faceIsland.get(id)
      if (!component) continue
      if (polygonInRegion(corners, region, containment)) result.add(component)
      else if (mode === 'island' && containment === 'inside') outsideIslands.add(component)
    }
  }
  for (const island of Array.from(outsideIslands)) result.delete(island)
  return result
}

/** Preserve UV corner identity at seams and reject mismatched render topology. */
export function uvScreenCornersMatchFace(face: UvFace, corners: ModelUvScreenFace['corners']): boolean {
  return corners.length >= 3 && corners.length === face.corners.length && corners.every((corner, index) => corner.id === face.corners[index].id)
}
