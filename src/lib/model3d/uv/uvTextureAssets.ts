import type { Model3DData } from '../types'
import type { ModelUvChannel } from './modelUvChannels'
import type { UvTopology } from './uvTopology'
import { uvTileOrigin, validUvTile } from './uvTiles'

/** A project image registered to one tile in a mesh's authored UV channel. */
export interface ModelUvTextureLink {
  readonly assetId: string
  readonly tile: number
}

/** Check portable references before looking up project assets. A source may
 * be reused on several tiles and appears once per tile. */
export function validModelUvTextures(links: readonly ModelUvTextureLink[] | undefined): boolean {
  if (links === undefined) return true
  if (!Array.isArray(links)) return false
  const seen = new Set<string>()
  return links.every(link => {
    if (!link || typeof link.assetId !== 'string' || !link.assetId || !validUvTile(link.tile)) return false
    const key = JSON.stringify([link.tile, link.assetId])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Visit authored primitive and imported channels. Default UVs own no images. */
export function modelUvTextureAssetIds(data?: Model3DData): Set<string> {
  const ids = new Set<string>()
  const collect = (channel: ModelUvChannel) => channel.textures?.forEach(link => ids.add(link.assetId))
  for (const object of data?.modeling?.objects ?? []) object.uv?.channels.forEach(collect)
  for (const instance of Object.values(data?.content?.instances ?? {})) {
    for (const meshes of Object.values(instance.meshUvs ?? {})) {
      for (const mesh of Object.values(meshes)) mesh.channels.forEach(collect)
    }
  }
  return ids
}

/** Adopt the image IDs of an imported composition, retaining channel and tile IDs. */
export function remapModelUvTextureImages(data: Model3DData, ids: ReadonlyMap<string, string>): Model3DData {
  if (!Array.from(modelUvTextureAssetIds(data)).some(id => ids.has(id))) return data
  const replace = <T extends ModelUvChannel>(channel: T): T => channel.textures
    ? { ...channel, textures: channel.textures.map(link => ({ ...link, assetId: ids.get(link.assetId) ?? link.assetId })) }
    : channel
  const modeling = data.modeling && { ...data.modeling, objects: data.modeling.objects.map(object => object.uv
    ? { ...object, uv: { ...object.uv, channels: object.uv.channels.map(replace) } } : object) }
  const content = data.content && { ...data.content, instances: Object.fromEntries(
    Object.entries(data.content.instances).map(([id, instance]) => [id, instance.meshUvs ? {
      ...instance, meshUvs: Object.fromEntries(Object.entries(instance.meshUvs).map(([owner, meshes]) => [
        owner, Object.fromEntries(Object.entries(meshes).map(([meshId, mesh]) => [
          meshId, { ...mesh, channels: mesh.channels.map(replace) },
        ])),
      ])),
    } : instance]),
  ) }
  return { ...data, modeling, content }
}

/** Project intersecting faces into the editor's 0–1, image-Y-down overlay.
 * The image surface clips polygons that cross the tile's boundaries. */
export function uvTextureTileGuide(topology: UvTopology | undefined, tile: number): { uvGuide: string; partialGuide: boolean } {
  const [u, v] = uvTileOrigin(tile)
  const paths: string[] = []
  for (const face of Array.from(topology?.faces.values() ?? [])) {
    const points = face.corners.map(corner => corner.uv)
    if (points.every(point => point[0] <= u) || points.every(point => point[0] >= u + 1)
      || points.every(point => point[1] <= v) || points.every(point => point[1] >= v + 1)) continue
    if (paths.length === 8192) return { uvGuide: paths.join(''), partialGuide: true }
    paths.push(`M${points.map(([x, y]) => `${(x - u).toFixed(6)},${(1 - y + v).toFixed(6)}`).join('L')}Z`)
  }
  return { uvGuide: paths.join(''), partialGuide: false }
}
