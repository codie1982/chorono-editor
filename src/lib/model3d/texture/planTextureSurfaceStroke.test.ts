import { describe, expect, it } from 'vitest'
import { planTextureSurfaceStroke } from './planTextureSurfaceStroke'
import { rasterTextureLayers } from './rasterTextureLayers'
import { assertTextureLayers, type TextureBrush, type TextureLayer } from './textureLayerSource'
import { textureScreenBounds, type ProjectedTextureTriangle, type ProjectedTextureVertex, type TextureSurfaceFrame } from './textureSurfaceProjection'

const brush: TextureBrush = { operation: 'paint', diameter: 60, spacing: .25, flow: .5, opacity: .8, hardness: 1, value: '#ffffff' }

/** Two draw triangles with independently configurable atlas placement and depth. */
function rect(x1: number, x2: number, u1: number, u2: number, depth = .5, target = true, wRight = 1): ProjectedTextureTriangle[] {
  const a: ProjectedTextureVertex = [x1, 0, depth, 1, u1, 1], b: ProjectedTextureVertex = [x2, 0, depth, wRight, u2, 1]
  const c: ProjectedTextureVertex = [x1, 100, depth, 1, u1, 0], d: ProjectedTextureVertex = [x2, 100, depth, wRight, u2, 0]
  const corners: ProjectedTextureTriangle['corners'][] = [[a, b, c], [b, d, c]]
  return corners.map(triangle => ({ corners: triangle, target, bounds: textureScreenBounds(triangle) }))
}
const frame = (...triangles: ProjectedTextureTriangle[]): TextureSurfaceFrame => ({ width: 100, height: 100, bounds: [0, 0, 100, 100], triangles })
const layer = (stroke: NonNullable<ReturnType<typeof planTextureSurfaceStroke>['stroke']>): TextureLayer =>
  ({ id: 'tl_test', name: 'Paint', kind: 'paint', port: 'map', opacity: 1, enabled: true, strokes: [stroke] })
const render = (layers: readonly TextureLayer[], tile = 1001, width = 128, height = 64) =>
  rasterTextureLayers({ port: 'map', width, height, tile, layers })
const alpha = (image: Uint8ClampedArray, u: number, v: number, width = 128, height = 64) =>
  image[(Math.floor((1 - v) * height) * width + Math.floor(u * width)) * 4 + 3]

describe('projected surface brush', () => {
  it('writes both sides of a seam while preserving unrelated texels and nearer occluders', () => {
    const scene = frame(...rect(0, 50, 0, .25), ...rect(50, 100, .75, 1), ...rect(44, 56, 0, 0, .25, false))
    const plan = planTextureSurfaceStroke(scene, brush, [[50, 50, 1]])
    expect(plan.outsideTiles).toBe(false)
    const layers = [layer(plan.stroke!)]
    expect(() => assertTextureLayers(JSON.parse(JSON.stringify(layers)))).not.toThrow()
    const image = render(layers)
    expect(alpha(image, .18, .5)).toBe(102)
    expect(alpha(image, .82, .5)).toBe(102)
    expect(alpha(image, .24, .5)).toBe(0)
    expect(alpha(image, .76, .5)).toBe(0)
    expect(alpha(image, .5, .5)).toBe(0)
  })

  it('projects a circular screen dab onto an asymmetric perspective UV footprint', () => {
    const scene = frame(...rect(0, 100, 0, 1, .5, true, 2))
    const { stroke } = planTextureSurfaceStroke(scene, { ...brush, diameter: 20 }, [[50, 50, 1]])
    const image = render([layer(stroke!)])
    expect(alpha(image, 1 / 3, 1 / 3)).toBe(102)
    expect(alpha(image, .5, .5)).toBe(0)
    expect(alpha(image, 1 / 3, .2)).toBe(0)
  })

  it('splits one stroke across unequal-resolution UDIM tiles and clips a missing destination', () => {
    const scene = frame(...rect(0, 100, 0, 2))
    const points = [[50, 50, 1]] as const
    const both = planTextureSurfaceStroke(scene, brush, points, [1001, 1002])
    expect(both.outsideTiles).toBe(false)
    expect(alpha(render([layer(both.stroke!)]), .9, .5)).toBe(102)
    const right = render([layer(both.stroke!)], 1002, 96, 128)
    expect(alpha(right, .1, .5, 96, 128)).toBe(102)
    expect(alpha(right, .9, .5, 96, 128)).toBe(0)
    const one = planTextureSurfaceStroke(scene, brush, points, [1001])
    expect(one.outsideTiles).toBe(true)
    expect(alpha(render([layer(one.stroke!)], 1002), .1, .5)).toBe(0)
  })

  it('skips atlas patches that meet only the bounding rectangle of the screen path', () => {
    const corners = [[5, 5, .4, 1, 0, 1], [15, 5, .4, 1, .25, 1], [5, 15, .4, 1, 0, .75]] as const
    const scene = frame({ corners, bounds: textureScreenBounds(corners), target: true })
    const result = planTextureSurfaceStroke(scene, { ...brush, diameter: 8 }, [[0, 100, 1], [100, 100, 1], [100, 0, 1]])
    expect(result).toEqual({ outsideTiles: false })
  })

  it('reduces stacked-chart coverage to one per dab and respects captured stroke opacity', () => {
    const scene = frame(...rect(0, 50, 0, 1), ...rect(50, 100, 0, 1))
    const { stroke } = planTextureSurfaceStroke(scene, brush, [[50, 50, 1]])
    expect(alpha(render([layer(stroke!)]), .5, .5)).toBe(102)
  })
})
