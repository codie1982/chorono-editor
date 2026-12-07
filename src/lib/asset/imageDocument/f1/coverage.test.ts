import { describe, expect, it } from 'vitest'
import { Matrix2D } from '../../../geometry/Matrix2D'
import { connectedImageCoverage } from '../connectedPixels'
import { alphaImageCoverage, combineImageCoverage, featherImageCoverage, imageCoverage,
  imageCoverageBounds, invertImageCoverage, rasterImageCoverage, transformImageCoverage } from './coverage'
import { paintImageCoverage } from './coveragePainting'

describe('F1 grayscale selection and mask coverage', () => {
  it('samples geometry at subpixel centers and preserves even-odd holes', () => {
    const mark = { kind: 'rect', start: { x: .5, y: 0 }, end: { x: 1.5, y: 1 } } as const
    expect(Array.from(rasterImageCoverage(2, 1, mark).values)).toEqual([.5, .5])
    expect(Array.from(rasterImageCoverage(2, 1, mark, true).values)).toEqual([1, 0])
    const rect = (start: number, end: number) => [{ x: start, y: start }, { x: end, y: start }, { x: end, y: end }, { x: start, y: end }]
    const donut = rasterImageCoverage(3, 3, { kind: 'rings', rings: [rect(0, 3), rect(1, 2)] })
    expect(Array.from(donut.values)).toEqual([1, 1, 1, 1, 0, 1, 1, 1, 1])
    const ellipse = rasterImageCoverage(3, 3, { kind: 'ellipse', start: { x: 0, y: 0 }, end: { x: 3, y: 3 } })
    expect(ellipse.values[4]).toBe(1)
    expect(ellipse.values[0]).toBeGreaterThan(0)
    expect(ellipse.values[0]).toBeLessThan(1)
  })

  it('combines independent scalar weights and distinguishes active empty coverage', () => {
    const a = imageCoverage(1, 1, .25), b = imageCoverage(1, 1, .5)
    expect(combineImageCoverage(a, b, 'add').values[0]).toBe(.5)
    expect(combineImageCoverage(a, b, 'subtract').values[0]).toBe(.125)
    expect(combineImageCoverage(a, b, 'intersect').values[0]).toBe(.25)
    expect(invertImageCoverage(a).values[0]).toBe(.75)
    expect(imageCoverageBounds(combineImageCoverage(null, b, 'subtract'))).toEqual({ x: 0, y: 0, width: 0, height: 0 })
    expect(a.values[0]).toBe(.25)
    expect(alphaImageCoverage(new Uint8ClampedArray([1, 2, 3, 64]), 1, 1).values[0]).toBeCloseTo(64 / 255, 7)
  })

  it('moves coverage by an inverse affine and feathers with the shared scalar Gaussian', () => {
    const source = imageCoverage(3, 1)
    source.values[0] = .5
    expect(Array.from(transformImageCoverage(source, Matrix2D.translation(-1, 0)).values)).toEqual([0, .5, 0])
    expect(Array.from(transformImageCoverage(source, Matrix2D.translation(-.5, 0)).values)).toEqual([.25, .25, 0])
    const impulse = imageCoverage(7, 7)
    impulse.values[24] = 1
    const gaussian = featherImageCoverage(impulse, 1)
    expect(gaussian.values[24]).toBeCloseTo(.1592411257, 7)
    expect(gaussian.values.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 7)
  })

  it('limits soft Wand to its component, with optional eight-neighbor traversal', () => {
    const byte = (channel: number) => [channel, channel, channel, 255]
    const rgba = new Uint8ClampedArray([0, 5, 200, 0, 200, 200].flatMap(byte))
    const component = connectedImageCoverage(rgba, 3, 2, { x: 0, y: 0 }, 0, 10)
    expect(Array.from(component.values)).toEqual([1, .5, 0, 1, 0, 0])
    const diagonal = new Uint8ClampedArray([0, 200, 200, 0].flatMap(byte))
    expect(Array.from(connectedImageCoverage(diagonal, 2, 2, { x: 0, y: 0 }, 0, 0, 4).values)).toEqual([1, 0, 0, 0])
    expect(Array.from(connectedImageCoverage(diagonal, 2, 2, { x: 0, y: 0 }, 0, 0, 8).values)).toEqual([1, 0, 0, 1])
    const barrier = imageCoverage(3, 2, .25)
    barrier.values[1] = 0
    expect(Array.from(connectedImageCoverage(rgba, 3, 2, { x: 0, y: 0 }, 0, 10, 4, barrier).values)).toEqual([.25, 0, 0, .25, 0, 0])
  })

  it('paints the temporary scalar plane with white and black ink', () => {
    const source = imageCoverage(2, 1, 1)
    const dab = { kind: 'stroke', id: 'stroke', color: '#ffffff', size: 1, opacity: .5,
      flow: 1, hardness: 1, points: [{ x: .5, y: .5, pressure: 1 }] } as const
    const hidden = paintImageCoverage(source, { ...dab, mode: 'erase' }, true)
    expect(Array.from(hidden.values)).toEqual([.5, 1])
    expect(Array.from(paintImageCoverage(hidden, { ...dab, mode: 'paint' }, true).values)).toEqual([.75, 1])
    expect(Array.from(source.values)).toEqual([1, 1])
    const antialiased=paintImageCoverage(source,{...dab,mode:'erase'},false)
    expect(antialiased.values[0]).toBeGreaterThan(.5)
    expect(antialiased.values[0]).toBeLessThan(1)
  })
})
