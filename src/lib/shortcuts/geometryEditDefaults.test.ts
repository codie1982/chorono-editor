import { describe, expect, it } from 'vitest'
import { ShortcutRegistry } from './ShortcutRegistry'
import { defaultBindings } from './defaultBindings'
describe('geometry Edit level defaults', () => {
  it.each(['1', '2', '3'])('keeps the 2D mapping of %s in canvas/spline/layer contexts', key => {
    const registry = new ShortcutRegistry(); registry.registerDefaults(defaultBindings)
    const event = { key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false } as KeyboardEvent
    const id = `canvas.edit.${['point', 'edge', 'object'][Number(key) - 1]}`
    expect(registry.resolve(event, 'canvas')).toBe(id)
    expect(registry.resolve(event, 'splineEdit')).toBe(id)
    expect(registry.resolve(event, 'layerPanel')).toBe(id)
    for (const context of ['timeline', 'textEdit', 'preview'] as const) expect(registry.resolve(event, context)).toBeNull()
    expect(registry.resolve({ ...event, shiftKey: true } as KeyboardEvent, 'canvas')).toBeNull()
  })

  it.each([['4', 'meshBorder'], ['5', 'meshObject']])('maps %s to the 2D Mesh %s action', (key, action) => {
    const registry = new ShortcutRegistry(); registry.registerDefaults(defaultBindings)
    const event = { key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false } as KeyboardEvent
    const id = 'canvas.edit.' + action
    expect(registry.resolve(event, 'canvas')).toBe(id)
    expect(registry.resolve(event, 'layerPanel')).toBe(id)
    for (const context of ['timeline', 'textEdit', 'splineEdit', 'preview'] as const) expect(registry.resolve(event, context)).toBeNull()
    expect(registry.resolve({ ...event, shiftKey: true } as KeyboardEvent, 'canvas')).toBeNull()
  })
  it.each([['1', 'vertex'], ['2', 'edge'], ['3', 'polygon'], ['4', 'border'], ['5', 'element']])('maps %s to the 3D %s mode', (key, mode) => {
    const registry = new ShortcutRegistry(); registry.registerDefaults(defaultBindings)
    const event = { key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false } as KeyboardEvent
    expect(registry.resolve(event, 'model3d')).toBe(`model3d.mesh.mode.${mode}`)
    expect(registry.resolve({ ...event, shiftKey: true } as KeyboardEvent, 'model3d')).toBeNull()
    expect(registry.resolve({ ...event, metaKey: true } as KeyboardEvent, 'model3d')).not.toBe(`model3d.mesh.mode.${mode}`)
  })
})
