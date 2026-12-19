import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { prepareProjectAdoption } from './projectAdoption'

it('checks recent viewport targets before adoption without editing the source', () => {
  const scene = emptyScene(), before = structuredClone(scene)
  expect(() => prepareProjectAdoption(scene, { kind: '3d', sceneId: 'removed' })).toThrow(/no longer/)
  expect(prepareProjectAdoption(scene, { kind: 'image' })).toEqual(prepareProjectAdoption(scene))
  expect(scene).toEqual(before)
})
