import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../defaults'
import { defaultRuntimeExporter } from './RuntimeExporter'
import { RuntimeValidator } from './RuntimeValidator'

describe('Runtime layer count diagnostics', () => {
  it.each([false, true])('exports an empty scene with one EMPTY_SCENE warning (helpers: %s)', helpers => {
    const scene = emptyScene()
    if (helpers) scene.editorGuides = {
      version: 1, guides: [],
      helpers: [{ id: 'point', kind: 'point', points: [{ x: 25, y: 10 }] }],
    }
    const result = defaultRuntimeExporter.export(scene)
    expect(result.warnings).toEqual([{ code: 'EMPTY_SCENE', message: 'Scene has no layers' }])
    expect(result.runtime.layers).toEqual([])
    expect(result.runtime).not.toHaveProperty('editorGuides')
  })

  it('reserves EXCESSIVE_LAYERS for counts above the configured limit', () => {
    const validator = new RuntimeValidator({ maxLayers: 1 })
    const scene = emptyScene()
    scene.layers.push(newRectLayer())
    expect(validator.validate(scene)).toEqual({ errors: [], warnings: [] })
    scene.layers.push(newRectLayer())
    expect(validator.validate(scene)).toEqual({
      errors: [],
      warnings: [expect.objectContaining({ code: 'EXCESSIVE_LAYERS' })],
    })
  })
})
