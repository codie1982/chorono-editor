import { describe, expect, it } from 'vitest'
import type { MaterialTexturePortId } from '../material/materialGraph'
import { rasterTextureLayers } from './rasterTextureLayers'
import type { TextureFaceIdDomain } from './textureFaceIds'
import { reorientTextureNormal } from './textureLayerSamples'
import { assertTextureLayers, type TextureLayer, type TextureLayerValue, type ImageTextureStroke } from './textureLayerSource'

const fill = (value: TextureLayerValue, port: MaterialTexturePortId = 'map', opacity = 1, id = 'fill'): TextureLayer =>
  ({ id: `tl_${id}`, name: 'Fill', port, opacity, enabled: true, kind: 'fill', value })
const paint = (...strokes: ImageTextureStroke[]): TextureLayer =>
  ({ id: 'tl_paint', name: 'Paint', port: 'map', opacity: 1, enabled: true, kind: 'paint', strokes })
const stroke = (options: Partial<ImageTextureStroke> = {}): ImageTextureStroke => ({
  operation: 'paint', diameter: 8, spacing: .25, flow: 1, opacity: 1, hardness: 1,
  value: '#ffffff', resolution: [32, 16], points: [[.25, .75, 1]], ...options,
})
const raster = (...layers: TextureLayer[]) => rasterTextureLayers({ port: 'map', width: 32, height: 16, layers })
const at = (image: Uint8ClampedArray, x: number, y: number) => Array.from(image.slice((y * 32 + x) * 4, (y * 32 + x) * 4 + 4))

describe('Texture Set layers', () => {
  it('resamples the same path and pressure field independently of pointer event density', () => {
    const two = stroke({ flow: .45, opacity: .5, points: [[.125, .75, .25], [.875, .75, 1]] })
    const split = stroke({ ...two, points: [[.125, .75, .25], [.375, .75, .5], [.625, .75, .75], [.875, .75, 1]] })
    const image = raster(paint(two))
    expect(raster(paint(split))).toEqual(image)
    expect(at(image, 24, 4)[3]).toBeGreaterThan(at(image, 6, 4)[3])
    expect(Math.max(...Array.from(image.filter((_, index) => index % 4 === 3)))).toBeLessThanOrEqual(128)
    expect(at(image, 12, 12)).toEqual([0, 0, 0, 0])
  })

  it('applies erase inside one layer, then blends the ordered stack', () => {
    const brush = paint(stroke(), stroke({ operation: 'erase', diameter: 2 }))
    const image = raster(fill('#0000ff'), brush)
    expect(at(image, 8, 4)).toEqual([0, 0, 255, 255])
    expect(at(image, 10, 4)).toEqual([255, 255, 255, 255])
    expect(at(raster(brush, fill('#0000ff')), 10, 4)).toEqual([0, 0, 255, 255])
    expect(at(raster(fill('#0000ff'), { ...brush, enabled: false }), 10, 4)).toEqual([0, 0, 255, 255])
  })

  it('clamps accumulated flow to stroke opacity and composites color in linear light', () => {
    const white = stroke({ opacity: .5, points: [[.25, .75, 1], [.75, .75, 1]] })
    expect(at(raster(paint(white)), 16, 4)).toEqual([255, 255, 255, 128])
    expect(at(raster(fill('#000000'), paint(white)), 16, 4)).toEqual([188, 188, 188, 255])
  })

  it('treats the same source as sRGB color or raw scalar per port', () => {
    const source = new Uint8ClampedArray([128, 22, 44, 255])
    expect(Array.from(rasterTextureLayers({ port: 'map', width: 1, height: 1, source, layers: [fill('#000000', 'map', .5)] })))
      .toEqual([92, 13, 29, 255])
    expect(Array.from(rasterTextureLayers({ port: 'roughnessMap', width: 1, height: 1, source,
      layers: [fill(0, 'roughnessMap', .5)] }))).toEqual([64, 64, 64, 255])
    expect(Array.from(source)).toEqual([128, 22, 44, 255])
  })

  it('combines normal layers directionally and preserves a neutral normal', () => {
    const port = 'normalMap'
    const compose = (...layers: TextureLayer[]) => rasterTextureLayers({ port, width: 1, height: 1, layers })
    const tilted = fill('#cd80e5', port), flat = fill('#8080ff', port, 1, 'flat')
    expect(compose(tilted, flat)).toEqual(compose(tilted))
    expect(compose(flat, tilted)).toEqual(compose(tilted))
    const bent = compose(tilted, fill('#80cce5', port, 1, 'detail'))
    expect(bent[0]).toBeGreaterThan(128)
    expect(bent[1]).toBeGreaterThan(128)
    expect(reorientTextureNormal([0, 0, -1], [0, 0, 1])).toEqual([0, -0, -1])
  })

  it('uses an optional pressure curve while preserving full-pressure mouse dabs', () => {
    const atPressure = (pressure: number, pressureGamma?: number) =>
      at(raster(paint(stroke({ points: [[.25, .75, pressure]], pressureGamma }))), 8, 4)
    expect(atPressure(.5)).toEqual([255, 255, 255, 128])
    expect(atPressure(.5, 2)).toEqual([255, 255, 255, 64])
    expect(atPressure(1, 2)).toEqual(atPressure(1))
    expect(() => assertTextureLayers([paint(stroke({ pressureGamma: .01 }))])).toThrow('stroke settings')
  })

  it('masks an exact face category by topology and tile, including overlapping UVs', () => {
    const topology = 'a'.repeat(16)
    const faceIds: TextureFaceIdDomain = { topology, triangles: [
      { id: 'f1', ordinal: 0, uv: [[0, 0], [.5, 0], [0, 1]] },
      { id: 'f10', ordinal: 1, uv: [[.5, 0], [1, 0], [1, 1]] },
      { id: 'f10', ordinal: 2, uv: [[0, 0], [.5, 0], [0, 1]] },
      { id: 'f10', ordinal: 3, uv: [[1, 0], [2, 0], [1, 1]] },
      { id: 'f1', ordinal: 4, uv: [[1.5, .5], [1.75, .5], [1.5, .75]] },
    ] }
    const source = { kind: 'faceIds', topology, ids: ['f1'] } as const
    const layer: TextureLayer = { ...fill('#ffffff'), mask: { source, effects: [] } }
    const evaluate = (tile: number, domain?: TextureFaceIdDomain) => rasterTextureLayers({
      port: 'map', width: 32, height: 16, tile, faceIds: domain, layers: [layer],
    })
    expect(() => assertTextureLayers(JSON.parse(JSON.stringify([layer])))).not.toThrow()
    expect(() => assertTextureLayers([{ ...layer, mask: { source: { ...source, ids: ['f1', 'f1'] }, effects: [] } }])).toThrow()
    expect(at(evaluate(1001, faceIds), 2, 14)).toEqual([255, 255, 255, 255])
    expect(at(evaluate(1001, faceIds), 30, 14)).toEqual([0, 0, 0, 0])
    expect(at(evaluate(1002, faceIds), 17, 7)[3]).toBe(255)
    expect(at(evaluate(1002, faceIds), 2, 14)[3]).toBe(0)
    expect(evaluate(1001, { ...faceIds, topology: 'b'.repeat(16) }).some(Boolean)).toBe(false)
    expect(evaluate(1001).some(Boolean)).toBe(false)
  })

  it('validates reopened source before it reaches the raster worker', () => {
    const layers = [fill(.25, 'roughnessMap'), paint(stroke())]
    expect(() => assertTextureLayers(JSON.parse(JSON.stringify(layers)))).not.toThrow()
    expect(() => assertTextureLayers([fill('#808080', 'roughnessMap')])).toThrow('layer value')
    expect(() => assertTextureLayers([paint(stroke({ points: [[.5, Infinity, 1]] }))])).toThrow('stroke points')
    expect(() => assertTextureLayers([paint(stroke({ spacing: 0 }))])).toThrow('stroke settings')
    expect(() => assertTextureLayers([layers[0], layers[0]])).toThrow('layer identity')
    expect(() => rasterTextureLayers({ port: 'map', width: 1024, height: 1024, layers })).toThrow('preview dimensions')
  })
})
