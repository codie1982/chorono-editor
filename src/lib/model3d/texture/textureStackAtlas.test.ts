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

it('stores only occupied pages for distant UDIMs and preserves hole addresses', () => {
  const tiles = { 1001: [1024, 1024], 1010: [1536, 768], 1231: [768, 1536], 1240: [1024, 512] } as const
  const dense = textureStackAtlasLayout(tiles)
  const sparse = textureStackAtlasLayout(tiles, undefined, undefined, true)
  expect([dense.width, dense.height]).toEqual([2040, 2040])
  expect([sparse.width, sparse.height]).toEqual([1024, 1025])
  expect(sparse.scale).toEqual([1, 1])
  expect(sparse.offset).toEqual([0, 0])
  expect(sparse.pages?.indices.filter(Boolean)).toEqual(Uint8Array.of(1, 2, 3, 4))
  sparse.tiles.forEach((tile, i) => {
    expect(sparse.pages?.indices[tile.id - sparse.pages.firstTile]).toBe(i + 1)
    expect([tile.x, tile.y]).toEqual([i % 2 * 512, Math.floor(i / 2) * 512])
  })
  expect(sparse.pages?.indices[10]).toBe(0)
})

it('uses the same affine layout for adjacent tiles and supports distant rows through the last valid UDIM', () => {
  const neighbors = { 1001: [1024, 1024], 1002: [1024, 512] } as const
  expect(textureStackAtlasLayout(neighbors, undefined, undefined, true)).toEqual(textureStackAtlasLayout(neighbors))

  const tiles = { 1001: [1024, 1024], 41960: [1024, 1024] } as const
  const layout = textureStackAtlasLayout(tiles, undefined, undefined, true)
  expect(layout.pages?.indices[40959]).toBe(2)
  expect(layout.pages?.height).toBe(160)
  expect(layout.tiles[1]).toMatchObject({ id: 41960, x: 512, y: 0 })
  expect(() => textureStackAtlasLayout(tiles)).toThrow('tile range')
})
