import { expect, it } from 'vitest'
import { EffectRegistry } from '../effects/EffectRegistry'
import { LayerRendererRegistry } from './LayerRendererRegistry'
import { newRectLayer } from '../defaults'

it('clears isolated extension registries without retaining stale dispatch', () => {
  const effects = new EffectRegistry(), layers = new LayerRendererRegistry()
  const layer = newRectLayer()
  effects.register({ type: 'sample', apply: image => image })
  layers.register({ id: 'sample', supports: () => true, render() {} })
  expect(effects.get('sample')).toBeDefined()
  expect(layers.find(layer)?.id).toBe('sample')
  const revision = layers.getRevision()
  layers.clear()
  effects.clear()
  expect(layers.getRevision()).toBeGreaterThan(revision)
  expect(layers.find(layer)).toBeUndefined()
  expect(effects.get('sample')).toBeUndefined()
})
