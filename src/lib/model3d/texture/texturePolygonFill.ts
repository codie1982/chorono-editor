import { uvTileOrigin } from '../uv/uvTiles'
import type { UvTopology } from '../uv/uvTopology'
import type { TextureFaceHit, TextureFaceIdDomain } from './textureFaceIds'
import type { PolygonTextureFill, TextureBrush } from './textureLayerSource'
import { clipTextureRect, overlapsTextureScreen, textureScreenBounds, textureTriangleBasis, type ScreenPoint } from './textureSurfaceProjection'

export type TexturePolygonFillMode = 'triangle' | 'polygon' | 'island' | 'mesh'

/** Resolve the hit scope from existing UV topology when needed, then filter
 * the evaluated stream to triangles from the active material slot. A linked
 * mesh follows shared topology edges across seams. Islands respect UV cuts.
 * UV coordinates are U-right/V-up in UDIM space. Zero-area triangles add no
 * coverage. Returns undefined when no selected area reaches a registered tile. */
export function planTexturePolygonFill(domain: TextureFaceIdDomain, hit: TextureFaceHit, mode: TexturePolygonFillMode,
  topology: UvTopology | undefined, tiles: readonly number[], brush: Pick<TextureBrush, 'value' | 'opacity'>): PolygonTextureFill | undefined {
  if (!brush.opacity) return undefined
  if (!domain.triangles.some(triangle => triangle.ordinal === hit.ordinal && triangle.id === hit.id)) return undefined
  const faces = fillFaces(hit.id, mode, topology)
  const selected = domain.triangles.filter(triangle => (mode === 'triangle' ? triangle.ordinal === hit.ordinal : faces.has(triangle.id))
    && !!textureTriangleBasis(triangle.uv, 1e-14))
  const touched = new Set<number>()
  const rects = tiles.map(tile => {
    const [u, v] = uvTileOrigin(tile)
    return { tile, rect: [u, v, u + 1, v + 1] as const }
  })
  const triangles = selected.filter(({ uv }) => {
    let admitted = false
    const bounds = textureScreenBounds(uv)
    const points = uv.map(([u, v]): ScreenPoint => [u, v])
    for (const { tile, rect } of rects) {
      if (!overlapsTextureScreen(bounds, rect)) continue
      const clipped = clipTextureRect(points, rect)
      const intersects = clipped.slice(2).some((point, index) => textureTriangleBasis([clipped[0], clipped[index + 1], point], 1e-14))
      if (!intersects) continue
      touched.add(tile)
      admitted = true
    }
    return admitted
  }).map(({ ordinal, uv }) => ({ ordinal, uv }))
  if (!triangles.length) return undefined
  return { projection: 'polygon-fill', operation: 'paint', value: brush.value, opacity: brush.opacity,
    topology: domain.topology, tiles: Array.from(touched).sort((a, b) => a - b), triangles }
}

/** Edge-connected components use topological adjacency even across separate UV
 * seams. The final texture scope still excludes the other material slots. */
function fillFaces(id: string, mode: TexturePolygonFillMode, topology: UvTopology | undefined): ReadonlySet<string> {
  if (mode === 'polygon' || mode === 'triangle') return new Set([id])
  if (!topology?.faces.has(id)) throw new Error('The selected mesh has no editable UV topology for this fill scope.')
  if (mode === 'island') return new Set(topology.islands.get(topology.faceIsland.get(id)!))
  const included = [id], seen = new Set(included), edges = new Set<string>()
  for (let i = 0; i < included.length; i++) {
    for (const edge of topology.faces.get(included[i])!.edges) {
      if (edges.has(edge)) continue
      edges.add(edge)
      for (const use of topology.edges.get(edge)!.uses) {
        if (seen.has(use.faceId)) continue
        seen.add(use.faceId)
        included.push(use.faceId)
      }
    }
  }
  return seen
}
