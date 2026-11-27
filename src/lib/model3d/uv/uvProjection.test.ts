import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three'
import { describe, expect, it } from 'vitest'
import { ModelPoseUvGeometry } from '../render/ModelPoseUvGeometry'
import { primitiveMeshSnapshot } from '../modeling/poly/meshSnapshot'
import { primitiveUvProjectionFaces } from './primitiveUvChannels'
import { projectUvFaces, type UvPosition, type UvProjectionFace } from './uvProjection'

/** Build a signed local polygon with distinct corner ordinals. */
function face(id: string, ...positions: UvPosition[]): UvProjectionFace {
  return { id, corners: positions.map((position, corner) => ({ id: `${id}.${corner}`, position })) }
}

describe('selected UV projection', () => {
  const front = face('front', [0, 0, 0], [4, 0, 0], [4, 2, 0], [0, 2, 0])
  const side = face('side', [4, 0, 0], [4, 0, -1], [4, 2, -1], [4, 2, 0])

  it('uses shape-preserving, centered planar coordinates and supports an explicit local axis', () => {
    const uv = projectUvFaces([front], { kind: 'planar', axis: 'auto' })
    expect(Object.values(uv)).toEqual([[0, .25], [1, .25], [1, .75], [0, .75]])
    expect(projectUvFaces([front], { kind: 'planar', axis: 'z' })).toEqual(uv)
    expect(() => projectUvFaces([front, side], { kind: 'planar', axis: 'z' })).toThrow('edge-on')
  })

  it('uses independent signed box directions at a common scale', () => {
    const back = face('back', [4, 0, -1], [0, 0, -1], [0, 2, -1], [4, 2, -1])
    const uv = projectUvFaces([front, side, back], { kind: 'box' })
    expect(Object.values(uv).slice(0, 4)).toEqual([[0, .25], [1, .25], [1, .75], [0, .75]])
    expect(Object.values(uv).slice(4, 8)).toEqual([[.375, .25], [.625, .25], [.625, .75], [.375, .75]])
    expect(Object.values(uv).slice(8)).toEqual([[0, .25], [1, .25], [1, .75], [0, .75]])
    expect(() => projectUvFaces([face('flat', [0, 0, 0], [1, 1, 0], [2, 2, 0])], { kind: 'box' })).toThrow('degenerate')
  })

  it('keeps Cylinder winding local to the seam and places caps in separate UV regions', () => {
    const mesh = primitiveUvProjectionFaces(primitiveMeshSnapshot({ kind: 'cylinder', height: 1, radius: .5 }))
    const selected = [mesh[0], mesh[23], mesh[24], mesh[25]]
    const uv = projectUvFaces(selected, { kind: 'cylinder', axis: 'y' }, mesh)
    const coordinates = (face: UvProjectionFace) => face.corners.map(corner => uv[corner.id])
    expect(coordinates(mesh[0]).map(point => point[0])).toEqual([23 / 24, 23 / 24, 1, 1])
    expect(coordinates(mesh[23])[2][0]).toBeCloseTo(1 / 24, 8)
    expect(coordinates(mesh[0]).map(point => point[1])).toEqual([2 / 3, 0, 0, 2 / 3])
    for (const [face, center] of [[mesh[24], .25], [mesh[25], .75]] as const) {
      for (const [u, v] of coordinates(face)) {
        expect(Math.hypot(u - center, v - 5 / 6)).toBeCloseTo(1 / 8, 8)
        expect(v).toBeGreaterThan(2 / 3)
      }
    }
    expect(projectUvFaces(selected.slice(0, 1), { kind: 'cylinder', axis: 'y' }, mesh))
      .toEqual(Object.fromEntries(mesh[0].corners.map(corner => [corner.id, uv[corner.id]])))
  })

  it('unwraps a face which crosses the seam between vertices on a translated local Z axis', () => {
    const mesh = primitiveUvProjectionFaces(primitiveMeshSnapshot({ kind: 'cylinder', height: 1, radius: .5 }))
    const bounds = mesh.map(face => ({ ...face, corners: face.corners.map(({ id, position: [x, y, z] }) =>
      ({ id, position: [x + 5, 6 - z, y + 10] as UvPosition })) }))
    const at = (turn: number, height: number): UvPosition =>
      [5 + .5 * Math.cos(turn * 2 * Math.PI), 6 + .5 * Math.sin(turn * 2 * Math.PI), height + 10]
    const seam = face('seam', at(.97, -.5), at(.03, -.5), at(.03, .5))
    const uv = projectUvFaces([seam], { kind: 'cylinder', axis: 'z' }, bounds)
    expect(uv['seam.0'][0]).toBeCloseTo(.97, 8)
    expect(uv['seam.1'][0]).toBeCloseTo(1.03, 8)
    expect(uv['seam.2'][1]).toBeCloseTo(2 / 3, 8)
  })

  it('maps Sphere poles to the per-face seam interval while preserving latitude', () => {
    const mesh = primitiveUvProjectionFaces(primitiveMeshSnapshot({ kind: 'sphere', radius: .5 }))
    const aboveSeam = mesh[0], belowSeam = mesh[23], south = mesh.at(-1)!
    const uv = projectUvFaces([aboveSeam, belowSeam, south], { kind: 'sphere', axis: 'y' }, mesh)
    expect(uv[aboveSeam.corners[0].id][0]).toBeCloseTo(1 - 1 / 48, 8)
    expect(uv[belowSeam.corners[0].id][0]).toBeCloseTo(1 / 48, 8)
    expect(uv[aboveSeam.corners[0].id][1]).toBe(1)
    expect(uv[aboveSeam.corners[1].id][1]).toBeCloseTo(15 / 16, 8)
    expect(uv[south.corners[1].id][1]).toBe(0)
    expect(() => projectUvFaces([front], { kind: 'sphere', axis: 'z' })).toThrow('radial span')
  })

  it('isolates edited triangle corners while preserving the indexed source and other attributes', () => {
    const source = new BufferGeometry()
    source.setIndex([0, 1, 2, 0, 2, 3])
    source.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 4, 0, 0, 4, 2, 0, 0, 2, 0], 3))
    source.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    source.setAttribute('tangent', new Float32BufferAttribute(Array(16).fill(1), 4))
    source.setAttribute('skinIndex', new Uint16BufferAttribute([7, 0, 0, 0, 3, 0, 0, 0, 5, 0, 0, 0, 9, 0, 0, 0], 4))
    source.morphAttributes.position = [source.getAttribute('position').clone()]
    source.morphTargetsRelative = true
    source.addGroup(0, 3, 0); source.addGroup(3, 3, 1)
    const owner = new ModelPoseUvGeometry()
    try {
      const result = owner.resolve(source, [{ id: 'uv_detail', name: 'Detail', set: 1, sourceSet: 0,
        points: { p0: [.125, .625] }, corners: { c0: [.25, .75], c1: [.5, .75], c2: [.5, .25] } }], true)
      expect(result.index).toBeNull()
      expect(Array.from(result.getAttribute('uv1').array)).toEqual([.25, .25, .5, .25, .5, .75, .125, .375, 1, 1, 0, 1])
      expect(Array.from(result.getAttribute('uv').array)).toEqual([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1])
      expect([0, 1, 2, 3, 4, 5].map(index => result.getAttribute('skinIndex').getX(index))).toEqual([7, 3, 5, 7, 5, 9])
      expect(result.morphAttributes.position?.[0].count).toBe(6)
      expect(result.morphTargetsRelative).toBe(true)
      expect(result.groups).toEqual(source.groups)
      expect(result.getAttribute('tangent')).toBeUndefined()
      expect(source.index?.count).toBe(6)
      expect(source.getAttribute('uv1')).toBeUndefined()
    } finally {
      owner.dispose()
      source.dispose()
    }
  })
})
