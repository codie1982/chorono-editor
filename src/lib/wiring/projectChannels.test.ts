import { describe, expect, it } from 'vitest'
import '../registry/bootstrap'
import { emptyScene, newRectLayer, newParameterWire } from '../defaults'
import { makeAddParameterWireCmd } from '../editor/commands-interactive'
import { makeNumericExpressionCommand } from '../editor/inputExpressions/NumericExpressionCommand'
import { readPropertyPath } from '../scene/properties/readPropertyPath'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import { prepareRenderFrame } from '../render/prepareRenderFrame'
import { makeWireRef } from './WireAdmission'
import { inspectWire } from './WirePreview'

const paths = ['transform.x','transform.y','transform.rotationDeg','transform.scaleX','transform.scaleY',
  'transform.anchorX','transform.anchorY','opacity','size.width','size.height']

for (const path of paths) describe('registered editor channel ' + path, () => {
  const control = { ...newRectLayer(), id: 'control' }
  control.transform.x = 2
  const layer = { ...newRectLayer(), id: 'target' }
  const scene = { ...emptyScene(), layers: [control, layer] }
  const wireSupported = !path.startsWith('size.') && !path.startsWith('transform.anchor')
  if (!wireSupported) it('rejects an Inspector-only target before changing the source', () => {
    const wire = newParameterWire({ source: makeWireRef(scene, control.id, 'transform.x'),
      target: makeWireRef(scene, layer.id, path), expression: 'source' })
    expect(() => makeAddParameterWireCmd(wire).execute(scene)).toThrow(/supported Wire target/)
    expect(scene.layers[1]).toBe(layer)
  })
  else for (const [expression, value] of [['source / 4', 0.5], ['source - 1', 1], ['source * 0.375', 0.75]] as const) {
    it('reconciles wire preview, source and frame for ' + expression, () => {
      const wire = newParameterWire({ source: makeWireRef(scene, control.id, 'transform.x'),
        target: makeWireRef(scene, layer.id, path), expression })
      const command = makeAddParameterWireCmd(wire)
      const applied = command.execute(scene)
      const result = parseSceneJson(JSON.stringify(applied), true)
      expect(inspectWire(wire, result)).toMatchObject({ value, error: null })
      expect(prepareRenderFrame(result, 0).overrides.get('layers.target.' + path)).toBe(value)
      expect(command.undo(applied)).toEqual(scene)
    })
  }
  for (const [text, expected] of [['1 / 2', 0.5], ['2 ^ 0', 1], ['(3 + 1) / 5', 0.8]] as const) {
    it('stores and reverses the numeric Inspector formula ' + text, () => {
      const cmd = makeNumericExpressionCommand(scene, layer.id, path, text)
      if (path.startsWith('size.') && expected < 1) {
        expect(() => cmd.execute(scene)).toThrow(/Minimum is 1/)
        expect(layer.size).toEqual({ width: 160, height: 80 })
        return
      }
      const applied = cmd.execute(scene)
      const next = parseSceneJson(JSON.stringify(applied), true)
      expect(readPropertyPath(next.layers[1], path)).toBe(expected)
      expect(next.layers[0]).toEqual(control)
      expect(cmd.undo(applied)).toEqual(scene)
    })
  }
})

for (const [name, patch, error] of [
  ['empty formula', { expression: ' ' }, /expression/],
  ['own input', { source: { layerId: 'b', propertyPath: 'transform.x', valueType: 'number' } }, /cycle/],
  ['unknown source', { source: { layerId: 'missing', propertyPath: 'transform.x', valueType: 'number' } }, /Source/],
  ['unknown destination', { target: { layerId: 'gone', propertyPath: 'opacity', valueType: 'number' } }, /target/],
  ['mistyped source', { source: { layerId: 'a', propertyPath: 'transform.x', valueType: 'boolean' } }, /Source/],
  ['mistyped destination', { target: { layerId: 'b', propertyPath: 'opacity', valueType: 'boolean' } }, /target/],
  ['partial formula', { expression: 'source +' }, /expression|expected|unexpected|operand/i],
  ['unbound target', { target: { layerId: 'b', propertyPath: '', valueType: 'number' } }, /endpoints/],
] as const) it('rejects ' + name + ' without inserting an invalid Wire', () => {
  const original = { ...emptyScene(), layers: ['a','b'].map(id => ({ ...newRectLayer(), id })) }
  const before = structuredClone(original)
  const wire = newParameterWire({ source: makeWireRef(original, 'a', 'transform.x'),
    target: makeWireRef(original, 'b', 'transform.x'), expression: 'source' })
  expect(() => makeAddParameterWireCmd({ ...wire, ...patch }).execute(original)).toThrow(error)
  expect(original).toEqual(before)
})
