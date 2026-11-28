import { BufferGeometry, Float32BufferAttribute } from 'three'
import { describe, expect, it } from 'vitest'
import { modelTextureFaceSource } from './modelTextureFaceSource'

describe('evaluated texture face IDs', () => {
  it('reads the same source ordinal and UVs after corner splitting, within the requested slot and draw range', () => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('uv', new Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2))
    geometry.setIndex([0, 1, 2, 1, 3, 2])
    geometry.addGroup(0, 3, 0)
    geometry.addGroup(3, 3, 1)
    geometry.setDrawRange(3, 3)
    const topology = 'a'.repeat(16)
    expect(modelTextureFaceSource(geometry, 0, topology, 'p0', 0).read().triangles).toEqual([])
    const expected = { topology, triangles: [{ id: 'f1', ordinal: 1, uv: [[1, 0], [1, 1], [0, 1]] }] }
    expect(modelTextureFaceSource(geometry, 0, topology, 'p1', 1).read()).toEqual(expected)
    const split = geometry.toNonIndexed()
    split.setDrawRange(3, 3)
    expect(modelTextureFaceSource(split, 0, topology, 'p1', 1).read()).toEqual(expected)
    split.dispose()
    geometry.dispose()
  })

  it('uses one polygon ID across native triangles and keys coverage by recent face assignment', () => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('uv', new Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2))
    geometry.setIndex([0, 1, 2, 1, 3, 2])
    geometry.userData.choronoFaceIds = ['f5', 'f5']
    const topology = 'b'.repeat(16)
    const base = modelTextureFaceSource(geometry, 0, topology, 'base', undefined, { slotId: 'base' })
    const reassigned = modelTextureFaceSource(geometry, 0, topology, 'base', undefined, {
      slotId: 'base', faceSlots: { f5: 'accent' },
    })
    expect(base.read().triangles.map(triangle => triangle.id)).toEqual(['f5', 'f5'])
    expect(reassigned.read().triangles).toEqual([])
    expect(base.key).not.toBe(reassigned.key)
    geometry.dispose()
  })
})
