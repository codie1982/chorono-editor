import { newAudioLayer, newImageLayer, newVideoLayer } from '../defaults'
import { buildSpriteGrid } from '../frameSequence/spriteGrid'
import { newModelLayer } from '../model3d/source/modelDefaults'
import type { Layer } from '../types/core'
import type { Asset } from './types'
import { imageSheetLayout } from './imageDocument/output'

/** Create a layer referencing an existing source without duplicating the asset
 * or reading files. Unsupported assets and sheets without an editable grid
 * return undefined. The caller owns placement and the timeline command. */
export function assetToLayer(asset: Asset): Layer | undefined {
  switch (asset.type) {
    case 'image': return newImageLayer(asset.id, asset.width ?? 200, asset.height ?? 150)
    case 'video': return newVideoLayer(asset.id, asset.width ?? 320, asset.height ?? 180, asset.durationMs)
    case 'audio': return newAudioLayer(asset.id, asset.durationMs)
    case 'model3d': return newModelLayer(`model3d_${crypto.randomUUID()}`, asset.id, asset.name)
    case 'spriteSheet': {
      const source = asset.editableImage
      if (!source) return
      const layout = imageSheetLayout(source)
      return { ...newImageLayer(asset.id, source.width, source.height), type: 'frameSequence', image: undefined,
        frameSequence: buildSpriteGrid(asset.id, { imageWidth: layout.width, imageHeight: layout.height,
          columns: layout.columns, rows: layout.rows, frameCount: source.frames.length, fps: source.fps }) }
    }
  }
}
