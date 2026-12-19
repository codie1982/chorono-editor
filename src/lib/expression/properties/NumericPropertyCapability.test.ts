import { expect, it } from 'vitest'
import '../../registry/bootstrap'
import { newRectLayer } from '../../defaults'
import { numericPropertyConstraints } from './NumericPropertyCapability'
import { propertyExpressionConstraints } from './PropertyExpressionCapability'

it('keeps legacy numeric bounds and reset values in sync with the constant formula schema', () => {
  const layer = newRectLayer()
  for (const path of ['opacity', 'size.width', 'transform.x']) {
    const legacy = numericPropertyConstraints(layer, path)
    expect(legacy).toEqual(propertyExpressionConstraints(layer, path, 'number', 'constant'))
  }
  expect(numericPropertyConstraints(layer, 'opacity')).toMatchObject({ min: 0, max: 1, defaultValue: 1 })
  expect(() => numericPropertyConstraints(layer, 'id')).toThrow()
})
