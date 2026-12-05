import { DEFAULT_TRANSFORM, emptyScene } from '../../defaults'
import type { Asset, ChronoScene } from '../../types'
import { collectGameSpriteVisuals } from './gameSpriteSource'
import type { GameProjectSourceV1 } from '../types'

/** Project current image revisions into ordinary renderable one-layer scenes.
 * Actor footprints stay fixed. The image layer contains a resized revision
 * within that footprint and the source image recipe stays in Texture Edit.
 * Missing assets have no derived scene so Play/Build report the broken link. */
export function resolveGameSpriteScenes(project: GameProjectSourceV1 | null | undefined,
  assets: readonly Asset[]): ReadonlyMap<string, ChronoScene> {
  const images = new Map(assets.filter(asset => asset.type === 'image').map(asset => [asset.id, asset]))
  const sources = new Map<string, ChronoScene>()
  for (const visual of collectGameSpriteVisuals(project)) {
    const { compositionId, sprite: { assetId, width, height } } = visual
    if (sources.has(compositionId)) continue
    const source = images.get(assetId)
    if (!source) continue
    const { editableImage: _editableImage, ...image } = source
    const scene = emptyScene()
    sources.set(compositionId, { ...scene, composition: { ...scene.composition, id: compositionId, width, height }, assets: [image],
      layers: [{ id: 'sprite', name: source.name, type: 'image', opacity: 1,
        transform: { ...DEFAULT_TRANSFORM, x: 0, y: 0 }, size: { width, height }, image: { assetId, objectFit: 'contain' } }] })
  }
  return sources
}
