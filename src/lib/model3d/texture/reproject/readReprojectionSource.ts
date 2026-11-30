import type { ModelUvChannel } from '../../uv/modelUvChannels'
import { BASE_UV_TILE } from '../../uv/uvTiles'
import { drawTextureStackAtlas } from '../drawTextureStackAtlas'
import { bindActiveMeshBakes, bindModelTextureStack, modelTextureStackHasOutput, type ModelTextureImageLookup } from '../modelTextureStackBinding'
import type { ModelTextureSet } from '../modelTextureSets'
import { fitTexturePreview, textureStackAtlasLayout } from '../textureStackAtlas'
import { MAX_REPROJECT_EDGE, type ReprojectPort, type TextureReprojectionRequest, type TextureReprojectionSurface } from './textureReprojection'

/** Flatten the original Texture Set channel through its normal compositor.
 * Borrow project images only for this synchronous read. The worker receives
 * detached bytes without a browser surface or asset lease. */
export function readReprojectionSource(set: ModelTextureSet, channels: readonly ModelUvChannel[], image: ModelTextureImageLookup,
  port: ReprojectPort, surface: TextureReprojectionSurface): TextureReprojectionRequest {
  const source = bindModelTextureStack(set, channels, image)
  const stack = port === 'normalMap' ? bindActiveMeshBakes(source, surface.sourceBakeKey) : source
  if (!modelTextureStackHasOutput(stack, port)) throw new Error('Add a source image, Texture Set layers or a current baked map first.')
  const ready = { ...stack, faces: { key: surface.sourceKey, topology: surface.source.topology, read: () => surface.source } }
  const [width, height] = fitTexturePreview(set.resolution, MAX_REPROJECT_EDGE, MAX_REPROJECT_EDGE)
  const layout = textureStackAtlasLayout({ [BASE_UV_TILE]: [width, height] })
  const canvas = drawTextureStackAtlas(ready, port, layout)
  const context = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) throw new Error('Reprojection needs readable source pixels.')
  return { ...surface, port, width, height, pixels: context.getImageData(0, 0, width, height).data }
}
