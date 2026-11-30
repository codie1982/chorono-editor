import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvCorner, UvTopology } from '../uvTopology'
import { validateUnwrappedUv, type UvLayoutTriangle } from '../validateUvLayout'
import { expectedUvWinding, uvFaceTriangles } from '../uvWinding'
import { BASE_UV_TILE, uvTileForPoints, uvTileOrigin } from '../uvTiles'
import { uvPackShape, type PackShape } from './uvPackGeometry'
import { uvPackPolicyForFaces, type UvIslandPackPolicy, type UvPackPolicyIndex } from './uvPackingSource'

export interface UvPackTileSpace {
  readonly tile: number
  readonly origin: UvPoint
  readonly resolution: UvPoint
}

export interface UvPackChart {
  readonly id: string
  readonly corners: readonly UvCorner[]
  readonly triangles: readonly UvLayoutTriangle[]
  readonly shape: PackShape
  readonly source: UvPackTileSpace
  readonly policy: UvIslandPackPolicy
  readonly fixed?: 'unselected' | 'hard pin' | 'shared UV point'
}

/** Read complete UV islands by their stable source face IDs. An unselected
 * island, a hard-pinned island or a point explicitly shared across islands
 * remains an obstacle. Soft targets follow the rigid island transform. */
export function buildUvPackCharts(topology: UvTopology, faceIds: readonly string[], pins: Readonly<Record<string, UvPin>>,
  tiles: ReadonlyMap<number, UvPoint>, policies: UvPackPolicyIndex): UvPackChart[] {
  const chosen = new Set(faceIds.map(id => {
    const island = topology.faceIsland.get(id)
    if (!island) throw new Error(`UV face ${id} is no longer available.`)
    return island
  }))
  const shared = sharedIslandPoints(topology)
  const orientations = expectedUvWinding(topology)
  const charts: UvPackChart[] = []
  for (const [id, faces] of Array.from(topology.islands)) {
    const entries = faces.map(face => topology.faces.get(face)!)
    const corners = entries.flatMap(face => face.corners)
    let fixed: UvPackChart['fixed']
    if (chosen.size && !chosen.has(id)) fixed = 'unselected'
    else if (corners.some(({ id }) => Object.hasOwn(pins, id) && pins[id].weight === undefined)) fixed = 'hard pin'
    else if (corners.some(({ pointId }) => shared.has(pointId))) fixed = 'shared UV point'
    const triangles = entries.flatMap(face => uvFaceTriangles(face, corner => corner.uv, orientations.get(face.id)))
    if (!fixed) validateUnwrappedUv(triangles)
    const authoredTile = uvTileForPoints(corners.map(corner => corner.uv))
    if (!fixed && tiles.size > 1 && (authoredTile === undefined || !tiles.has(authoredTile))) {
      throw new Error(authoredTile === undefined ? `UV island ${id} crosses a tile boundary. Split it before UDIM packing.`
        : `Set the resolution of source tile ${authoredTile} before packing UV island ${id}.`)
    }
    const tile = authoredTile !== undefined && tiles.has(authoredTile) ? authoredTile : BASE_UV_TILE
    const source = { tile, origin: uvTileOrigin(tile), resolution: tiles.get(tile)! }
    const shape = uvPackShape(triangles, source.resolution, source.origin)
    const policy = fixed ? {} : uvPackPolicyForFaces(policies, faces)
    if (shape) charts.push({ id, corners, triangles, shape, source, policy, fixed })
  }
  return charts
}

/** Identify point IDs that cannot be moved as parts of separate charts. */
function sharedIslandPoints(topology: UvTopology): ReadonlySet<string> {
  const owners = new Map<string, string>()
  const shared = new Set<string>()
  for (const [id, face] of Array.from(topology.faces)) {
    const island = topology.faceIsland.get(id)!
    for (const { pointId } of face.corners) {
      const previous = owners.get(pointId)
      if (previous === undefined) owners.set(pointId, island)
      else if (previous !== island) shared.add(pointId)
    }
  }
  return shared
}
