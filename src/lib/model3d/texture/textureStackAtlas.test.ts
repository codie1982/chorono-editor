import { expect, it } from 'vitest'
import { fitTexturePreview, textureStackAtlasLayout } from './textureStackAtlas'

it('places rectangular UDIM tiles in image order and preserves their normalized glTF UVs', () => {
  const atlas = textureStackAtlasLayout({ 1001: [2048, 1024], 1002: [1024, 1024], 1011: [200, 100] })
  expect(atlas.scale).toEqual([.5, .5])
  expect(atlas.offset[0]).toBeCloseTo(0)
  expect(atlas.offset[1]).toEqual(.5)
  expect([atlas.width, atlas.height]).toEqual([1024, 1024])
  expect(atlas.tiles).toEqual([
    { id: 1001, x: 0, y: 512, resolution: [512, 256] },
    { id: 1002, x: 512, y: 512, resolution: [512, 512] },
    { id: 1011, x: 0, y: 0, resolution: [200, 100] },
  ])
  expect(fitTexturePreview([2048, 1024])).toEqual([512, 256])
})

it('reduces dense atlas resolution and reports a tile span that exceeds the bounded profile', () => {
  const tiles = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [1001 + index, [1024, 1024]] as const))
  const atlas = textureStackAtlasLayout(tiles)
  expect(atlas.width).toBeLessThanOrEqual(2048)
  expect(atlas.tiles[9].x).toBe(9 * atlas.cellWidth)
  expect(() => textureStackAtlasLayout({ 1001: [1024, 1024], 22001: [1024, 1024] })).toThrow('tile range')
})
