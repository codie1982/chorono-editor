import { expect, it } from 'vitest'
import { ShortcutRegistry } from './ShortcutRegistry'
import { defaultBindings } from './defaultBindings'

it('shows a modified click as a pointer chord in shortcut references', () => {
  const registry = new ShortcutRegistry()
  registry.register({
    id: 'model3d.mesh.testClick', label: 'Test click', contexts: ['model3d'],
    binding: { type: 'gesture', gesture: 'click', button: 'left', modifiers: ['meta', 'shift'] },
  })

  expect(registry.displayString('model3d.mesh.testClick', true)).toBe('⌘ + Shift + Left click')
  expect(registry.displayString('model3d.mesh.testClick')).toBe('Ctrl + Shift + Left click')
})

it('resolves a remapped camera key, rejects a conflict and restores the default', () => {
  const registry = new ShortcutRegistry()
  registry.registerDefaults(defaultBindings)
  const id = 'model3d.nav.sceneCameras'
  const event = (key: string) => ({ key, altKey: false, metaKey: false, ctrlKey: false, shiftKey: false }) as KeyboardEvent
  registry.replaceBindings({ [id]: { type: 'keyboard', key: 'y' } })
  expect(registry.resolve(event('y'), 'model3d')).toBe(id)
  expect(registry.resolve(event('c'), 'model3d')).toBeNull()
  expect(registry.displayString(id)).toBe('Y')
  expect(() => registry.replaceBindings({ [id]: { type: 'keyboard', key: 'g' } })).toThrow('already assigned')
  expect(registry.resolve(event('y'), 'model3d')).toBe(id)
  registry.replaceBindings({})
  expect(registry.resolve(event('c'), 'model3d')).toBe(id)
})
