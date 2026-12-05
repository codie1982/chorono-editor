import type { Asset } from '../../asset/types'
import { IMAGE_DOCUMENT_LIMITS, imageId } from '../../asset/imageDocument'
import { imageDocumentFromAsset } from '../../asset/imageDocument/sceneAdapter'
import { acquireOutputCanvas, editorOutputResources, encodeOutputCanvas, outputBlobBase64 } from '../../export/resources'
import type { Model3DResource } from '../types'
import type { ImportedUvTextureSource } from './importedUvTextureSources'

/** Copy one decoded glTF texture into an uncommitted, portable image document
 * at native resolution. The model stays leased by the calling workspace. If
 * its source expires while queued, the draw fails before returning a document.
 * Output canvases and PNG/base64 staging are released on failure and success. */
export async function embeddedTextureDraft(resource: Pick<Model3DResource, 'drawTexturePreview'>,
  source: ImportedUvTextureSource, signal?: AbortSignal) {
  const { width, height, index } = source
  if (Math.max(width, height) > IMAGE_DOCUMENT_LIMITS.dimension)
    throw new Error('Texture Edit supports static images up to 4096 × 4096 pixels at their original resolution.')
  const output = await editorOutputResources.run(async (scope, active) => {
    const { canvas, context } = acquireOutputCanvas(scope, width, height)
    const drawn = resource.drawTexturePreview?.(context, index, width, height)
    if (!drawn || drawn.width !== width || drawn.height !== height) throw new Error('The embedded model image is unavailable.')
    const { value: png } = await encodeOutputCanvas(scope, canvas, 'png', 1, active, 24 * 1024 ** 2)
    const { value: base64 } = await outputBlobBase64(scope, png, undefined, active)
    return { url: `data:image/png;base64,${base64}`, bytes: png.size }
  }, { signal })
  try {
    const asset: Asset = { id: imageId(), name: source.name.trim().slice(0, 200), type: 'image', width, height,
      url: output.value.url, storage: { mode: 'embedded' }, metadata: { filesize: output.value.bytes } }
    return imageDocumentFromAsset(asset, [])
  } finally { output.release() }
}
