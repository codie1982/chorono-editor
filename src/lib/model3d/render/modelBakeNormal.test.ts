import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three'
import { describe, expect, it } from 'vitest'
import { captureTextureBake } from './captureTextureBake'
import { modelBakeTargetKey, writeModelBakeTangents } from './modelBakeTangents'
import { previewTextureBake } from '../texture/bake/previewTextureBake'

describe('cage normal transfer', () => {
  it('preserves signed mirrored tangent coefficients and emits a neutral diagnostic miss', () => {
    const lowGeometry = new BufferGeometry()
    lowGeometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
    lowGeometry.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    lowGeometry.setAttribute('uv', new Float32BufferAttribute([1, 1, 0, 1, 1, 0], 2))
    lowGeometry.setIndex([0, 1, 2])
    const highGeometry = lowGeometry.clone()
    highGeometry.setAttribute('position', new Float32BufferAttribute([0, 0, .05, 1, 0, .25, 0, 1, .35], 3))
    const m = new MeshStandardMaterial()
    const low = new Mesh(lowGeometry, m), high = new Mesh(highGeometry, m)
    const exported = lowGeometry.toNonIndexed()
    try {
      highGeometry.deleteAttribute('normal')
      low.updateMatrixWorld(true); high.updateMatrixWorld(true)
      const meshes = captureTextureBake(low, high, 0, () => true, 'normal')
      const result = previewTextureBake({ ...meshes, mode: 'normal', tile: 1001, width: 8, height: 8, outward: .5, inward: .01 })
      expect(result.counts).toEqual({ hit: 36, miss: 0, multiple: 0, uvOverlap: 0 })
      expect(Array.from(result.normalPixels!.slice(7 * 4, 8 * 4))).toEqual([151, 92, 247, 255])
      const missing = previewTextureBake({ ...meshes, mode: 'normal', tile: 1001, width: 8, height: 8, outward: .001, inward: .01 })
      expect(missing.counts.miss).toBe(36)
      expect(Array.from(missing.normalPixels!.slice(7 * 4, 8 * 4))).toEqual([128, 128, 255, 255])
      expect(modelBakeTargetKey(exported, 0)).toBe(meshes.targetKey)
      writeModelBakeTangents(exported, [0])
      expect(Array.from(exported.getAttribute('tangent').array)).toEqual([-1, 0, 0, -1, -1, 0, 0, -1, -1, 0, 0, -1])
      const edited = exported.clone()
      edited.getAttribute('uv').setXY(0, .75, 1)
      expect(modelBakeTargetKey(edited, 0)).not.toBe(meshes.targetKey)
      edited.dispose()
    } finally { lowGeometry.dispose(); highGeometry.dispose(); exported.dispose(); m.dispose() }
  })
})
