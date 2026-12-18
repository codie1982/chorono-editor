import { expect, it } from 'vitest'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import type { Model3DData } from '../types'
import { filterModelRenderTarget } from './modelRenderTarget'

it('isolates and excludes a picked model without deleting references or changing the source', () => {
  const origin = { x: 0, y: 0, z: 0 }
  const initial: Model3DData = { version: 6, assetId: 'empty', position: origin, rotation: origin, scale: 1,
    camera: { yaw: 0, pitch: 0, distance: 2, targetX: 0, targetY: 0, targetZ: 0, fov: 45 },
    lighting: { ambient: 1, key: 1 } }
  const box = { id: 'source', name: 'Box', geometry: { kind: 'box' as const, width: 1, height: 1, depth: 1 },
    position: origin, rotation: origin, scale: 1, color: '#ffffff' }
  const model: Model3DData = { ...initial, modeling: { version: 1, objects: [box, { ...box, id: 'model', referenceOf: 'source' }] } }
  const target = { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: 'model', name: 'Box' }
  expect(filterModelRenderTarget(model, { ...target, mode: 'visible' })).toBe(model)
  const placement = filterModelRenderTarget(model, { ...target, mode: 'only' })
  expect(placement.modeling?.objects.map(object => [object.id, object.referenceOf, object.renderable])).toEqual([
    ['source', undefined, false], ['model', 'source', undefined],
  ])
  expect(filterModelRenderTarget(model, { ...target, mode: 'exclude' }).modeling?.objects[1].renderable).toBe(false)
  expect(model.modeling?.objects.every(object => object.renderable === undefined)).toBe(true)
  expect(() => filterModelRenderTarget(model, { ...target, nodeId: 'missing', mode: 'only' })).toThrow('missing')
})
