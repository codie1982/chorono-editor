import { describe, expect, it } from 'vitest'
import { emptyScene, newCircleLayer, newEllipseLayer, newRectLayer } from '../../defaults'
import { Matrix2D } from '../../geometry/Matrix2D'
import { layerTangentContacts, measureViewport } from './measurementCommands'

describe('Point → Tangent and source-layer measurements', () => {
  it.each([
    { name: 'Circle', create: newCircleLayer },
    { name: 'Ellipse', create: newEllipseLayer },
  ])('resolves both contacts on a 100 px disk from $name', ({ create }) => {
    const layer = create()
    layer.size = { width: 100, height: 100 }
    layer.transform = { ...layer.transform, x: 100, y: 100 }
    const origin = { x: 250, y: 150 }
    const contacts = layerTangentContacts(layer, Matrix2D.translation(100, 100), origin)
    // The projection of the radius onto the center-to-origin vector is r²/d = 25 px.
    expect(contacts).toHaveLength(2)
    contacts.forEach((p, index) => {
      expect(p.x).toBeCloseTo(175)
      expect(p.y).toBeCloseTo(150 + (index ? 1 : -1) * 25 * Math.sqrt(3))
    })
    const scene = { ...emptyScene(), layers: [layer] }
    expect(measureViewport(scene, { kind: 'tangent', layerId: layer.id, points: [origin] }))
      .toEqual({ kind: 'tangent', contacts })
  })

  it('uses the inscribed Circle in a rectangular box and transports contacts through an affine map', () => {
    const layer = newCircleLayer()
    layer.size = { width: 120, height: 60 }
    const matrix = new Matrix2D(0, 2, -1, 0, 90, 20)
    const contacts = layerTangentContacts(layer, matrix, { x: 60, y: 260 })
    expect(contacts).toHaveLength(2)
    expect(contacts[0].x).toBeCloseTo(60 + 15 * Math.sqrt(3))
    expect(contacts[1].x).toBeCloseTo(60 - 15 * Math.sqrt(3))
    for (const point of contacts) expect(point.y).toBeCloseTo(170)
    expect(layerTangentContacts(layer, matrix, { x: 60, y: 140 })).toEqual([])
    expect(layerTangentContacts(layer, matrix, { x: 60, y: 200 })).toEqual([{ x: 60, y: 200 }])
    expect(layerTangentContacts(layer, Matrix2D.scale(0), { x: 60, y: 260 })).toEqual([])
  })

  it('does not fit a fictitious circle to an oval or admit a rectangle as a tangent source', () => {
    const origin = { x: 240, y: 40 }
    expect(layerTangentContacts(newEllipseLayer(), Matrix2D.identity(), origin)).toEqual([])
    const rect = newRectLayer()
    expect(() => measureViewport({ ...emptyScene(), layers: [rect] }, {
      kind: 'tangent', layerId: rect.id, points: [origin],
    })).toThrow(/Choose a circle/)
  })
})
