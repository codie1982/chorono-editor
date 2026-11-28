import type { Asset } from '../../../asset/types'
import type { MeshBakeMode } from './textureBakeSource'

/** Encode detached linear RGBA8 bytes as a portable PNG image asset. The
 * material sampler declares linear data. No runtime canvas enters the draft. */
export function createMeshBakeAsset(mode: MeshBakeMode | 'reproject', pixels: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, name: string): Asset {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Applying a mesh bake requires a 2D image encoder.')
  context.putImageData(new ImageData(pixels, width, height), 0, 0)
  return encodedMeshBakeAsset(mode, canvas.toDataURL('image/png'), width, height, name)
}

/** Adopt the PNG's registered dimensions and assign a portable image ID. */
export function encodedMeshBakeAsset(mode: MeshBakeMode | 'reproject', url: string, width: number, height: number, name: string): Asset {
  const prefix = mode === 'reproject' ? 'uv_reproject' : `${mode}_bake`
  return { id: `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`, type: 'image',
    name: name.slice(0, 156) + '.png', width, height, url, storage: { mode: 'embedded' } }
}
