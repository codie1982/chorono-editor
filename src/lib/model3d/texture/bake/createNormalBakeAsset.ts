import type { Asset } from '../../../asset/types'

/** Encode detached linear RGBA8 bytes as a portable PNG image asset. The
 * material sampler declares linear data. No runtime canvas enters the draft. */
export function createNormalBakeAsset(pixels: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, name: string): Asset {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Applying a normal bake requires a 2D image encoder.')
  context.putImageData(new ImageData(pixels, width, height), 0, 0)
  const url = canvas.toDataURL('image/png')
  return { id: `normal_bake_${crypto.randomUUID().replaceAll('-', '')}`, type: 'image',
    name: name.slice(0, 156) + '.png', width, height, url, storage: { mode: 'embedded' } }
}
