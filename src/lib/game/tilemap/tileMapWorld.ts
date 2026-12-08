import type { Level, SceneEntity } from '../types'
import { gameTileMapVisualId } from './geometry'

/** Tile artwork is a world visual with a reserved ID outside authored Actor IDs. */
export function isGameTileMapVisualId(value: string): boolean {
  return value.startsWith('tilemap:')
}

/** Reuse the visual projection and camera transform without adding tile objects
 * to editor selection, behavior bindings, saves or the authored Level. */
export function gameTileMapWorldVisuals(level: Pick<Level, 'id' | 'tileMaps'>): SceneEntity[] {
  const visuals: SceneEntity[] = []
  for (const map of level.tileMaps ?? []) {
    if (!map.tiles.some(tile => tile >= 0)) continue
    const id = gameTileMapVisualId(level.id, map.id)
    visuals.push({
      id, name: map.name,
      transform: {
        x: map.x + map.columns * map.cellWidth / 2,
        y: map.y + map.rows * map.cellHeight / 2,
        rotation: 0, scaleX: 1, scaleY: 1,
      },
      components: [{ id, type: 'visual2d', compositionId: id }],
    })
  }
  return visuals
}
