import { afterEach, expect, it, vi } from 'vitest'
import { Texture, TextureLoader } from 'three'
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js'
import { useEmbeddedModelImages } from './embeddedModelImages'

afterEach(() => vi.unstubAllGlobals())
function testParser() {
  const getDependency = vi.fn(async () => new ArrayBuffer(1))
  const parser = { json: { images: [{ mimeType: 'image/png', bufferView: 0 }, { uri: 'data:image/jpeg;base64,' }] },
    getDependency, loadImageSource: vi.fn(async () => new Texture()) } as unknown as GLTFParser
  const release = vi.fn(), close = vi.fn(), failed = vi.fn()
  const frame = { close: release }
  vi.stubGlobal('ImageDecoder', class { decode() { return Promise.resolve({ image: frame }) } close = close })
  const bitmap = vi.fn(async () => ({ width: 4096, height: 4096 }))
  vi.stubGlobal('createImageBitmap', bitmap)
  const fallback = parser.loadImageSource
  useEmbeddedModelImages(parser, Texture, new AbortController().signal, failed)
  return { parser, bitmap, close, release, fallback, failed, getDependency }
}
it('shares one full-resolution bitmap across samplers and releases temporary resources', async () => {
  const t = testParser(), loader = new TextureLoader()
  const [a, b] = await Promise.all([0, 0].map(id => t.parser.loadImageSource(id, loader)))
  expect(a).not.toBe(b)
  expect(a.image).toBe(b.image)
  expect(a.image).toMatchObject({ width: 4096, height: 4096 })
  expect(t.getDependency).toHaveBeenCalledWith('bufferView', 0)
  expect(t.bitmap).toHaveBeenCalledOnce()
  expect(t.close).toHaveBeenCalledOnce()
  expect(t.release).toHaveBeenCalledOnce()
  await t.parser.loadImageSource(1, loader)
  expect(t.fallback).toHaveBeenCalledOnce()
  expect(t.failed).not.toHaveBeenCalled()
})
it('reports errors to the owner even if the loader catches them', async () => {
  const t = testParser()
  t.bitmap.mockRejectedValueOnce(new Error('bad image'))
  await expect(t.parser.loadImageSource(0, new TextureLoader())).rejects.toThrow('bad image')
  expect(t.failed).toHaveBeenCalledOnce()
  expect(t.close).toHaveBeenCalledOnce()
  expect(t.release).toHaveBeenCalledOnce()
})
