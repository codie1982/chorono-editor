import type { Asset } from '../../types'
import { isGameSourceId } from '../sourceValidation'
import type { GameComponent, GameProjectSourceV1, GameSpriteSource, GameVisual2D } from '../types'

type SpriteVisual = GameVisual2D & { readonly sprite: GameSpriteSource }

/** The planar player allocates a bounded integer-pixel surface for each visual. */
function spriteDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 4096
}

/** Validate saved source identity and the fixed Game footprint independently
 * of the image revision and its current native pixel dimensions. */
export function isGameSpriteSource(value: unknown): value is GameSpriteSource {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const sprite = value as Partial<GameSpriteSource>
  return isGameSourceId(sprite.assetId) && spriteDimension(sprite.width) && spriteDimension(sprite.height)
}

/** A project image with known dimensions can size a new static Sprite Actor. */
export function canPlaceGameSprite(asset: Asset | undefined): asset is Asset & { width: number; height: number } {
  return asset?.type === 'image' && isGameSourceId(asset.id) && spriteDimension(asset.width) && spriteDimension(asset.height)
}

/** Read shared and local bindings, including prefab members, without resolving
 * transforms or loading media. Source order governs same-texture reuse. */
export function collectGameSpriteVisuals(project: GameProjectSourceV1 | null | undefined): readonly SpriteVisual[] {
  const visuals: SpriteVisual[] = []
  const collect = (components: readonly GameComponent[]) => {
    for (const component of components) if (component.type === 'visual2d' && component.sprite) {
      visuals.push({ type: 'visual2d', compositionId: component.compositionId, sprite: component.sprite })
    }
  }
  for (const definition of project?.definitions ?? []) {
    collect(definition.components)
    for (const member of definition.assembly?.members ?? []) collect(member.components)
  }
  for (const level of project?.levels ?? []) for (const actor of level.entities) collect(actor.components)
  return visuals
}

/** Return shared image IDs used by authored sprite instances and linked tile atlases. */
export function gameImageAssetIds(project: GameProjectSourceV1 | null | undefined): ReadonlySet<string> {
  const ids = new Set(collectGameSpriteVisuals(project).map(visual => visual.sprite.assetId))
  for (const atlas of project?.tileAtlases ?? []) if (atlas.texture) ids.add(atlas.texture.assetId)
  return ids
}
