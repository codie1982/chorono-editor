import { DEFAULT_TRANSFORM, emptyScene } from '../../defaults'
import { buildSpriteGrid } from '../../frameSequence/spriteGrid'
import type { ChronoScene, Layer } from '../../types'
import type { GameProjectSourceV1 } from '../types'
import { gameTileMapVisualId } from './geometry'
import type { GameTileAtlasV1, GameTileMapV1 } from './types'

/** Project the map's visible cells through the same crop renderer as sprite
 * playback. Composition coordinates are relative to the map's upper-left.
 * Frame ordinals stay row-major when a new compatible raster is imported. */
export function makeGameTileMapScene(visualId: string, map: GameTileMapV1, atlas: GameTileAtlasV1): ChronoScene {
  const { id, name, type, url, width, height } = atlas.asset
  const sprite = buildSpriteGrid(id, { imageWidth: width, imageHeight: height, columns: atlas.columns, rows: atlas.rows,
    frameCount: atlas.frameCount, fps: atlas.fps })
  const layers: Layer[] = []
  map.tiles.forEach((tile, index) => {
    if (tile < 0) return
    const x = index % map.columns * map.cellWidth
    const y = Math.floor(index / map.columns) * map.cellHeight
    layers.push({ id: 'tile-' + index, name: `${map.name} ${index}`, type: 'frameSequence', opacity: 1,
      transform: { ...DEFAULT_TRANSFORM, x, y }, size: { width: map.cellWidth, height: map.cellHeight },
      frameSequence: { ...sprite, fixedFrame: tile, objectFit: 'fill' } })
  })
  const scene = emptyScene()
  return { ...scene, assets: [{ id, name, type, url, width, height }], layers,
    composition: { ...scene.composition, id: visualId, width: map.columns * map.cellWidth, height: map.rows * map.cellHeight } }
}

/** Generate only reachable nonempty maps for an editor preview or standalone
 * player. Missing sources have no derived image and remain diagnosable. */
export function resolveGameTileMapScenes(project: Pick<GameProjectSourceV1, 'levels' | 'tileAtlases'> | null | undefined): ReadonlyMap<string, ChronoScene> {
  const atlases = new Map(project?.tileAtlases?.map(atlas => [atlas.id, atlas]))
  const result = new Map<string, ChronoScene>()
  for (const level of project?.levels ?? []) {
    for (const map of level.tileMaps ?? []) {
      const atlas = atlases.get(map.atlasId)
      if (atlas?.kind !== 'tileset' || !map.tiles.some(tile => tile >= 0)) continue
      const id = gameTileMapVisualId(level.id, map.id)
      result.set(id, makeGameTileMapScene(id, map, atlas))
    }
  }
  return result
}
