import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three'
import { describe, expect, it } from 'vitest'
import { captureTextureBake } from './captureTextureBake'
import { previewTextureBake } from '../texture/bake/previewTextureBake'

describe('captureTextureBake', () => {
  it('honors low material groups, inverse-transpose normals and explicit high scene transforms', () => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3))
    geometry.setAttribute('uv', new Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2))
    geometry.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    geometry.addGroup(0, 3, 0)
    geometry.addGroup(3, 3, 1)
    const material = new MeshStandardMaterial()
    const low = new Mesh(geometry, [material, material])
    const high = new Mesh(geometry, material)
    try {
      low.scale.set(2, 1, 1); high.scale.copy(low.scale)
      low.position.set(6, 0, 0); high.position.set(6, 0, .04)
      high.visible = false
      low.updateMatrixWorld(true); high.updateMatrixWorld(true)
      const result = captureTextureBake(low, high, 0, (_face, materialIndex) => materialIndex === 1)
      expect(result.target).toEqual([{
        ordinal: 1, positions: [[6, 0, 0], [8, 1, 0], [6, 1, 0]], normals: [[0, 0, 1], [0, 0, 1], [0, 0, 1]],
        uv: [[0, 0], [1, 1], [0, 1]],
      }])
      expect(result.source[0].positions[0]).toEqual([6, 0, .04])
      const preview = previewTextureBake({ ...result, width: 4, height: 4, tile: 1001, outward: .1, inward: .1 })
      expect(preview.counts).toEqual({ hit: 10, miss: 0, multiple: 0, uvOverlap: 0 })
      expect(() => captureTextureBake(low, low, 0, () => true)).toThrow('different mesh')
    } finally { geometry.dispose(); material.dispose() }
  })
})
