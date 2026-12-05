import { expect, it } from 'vitest'
import { ShortcutRegistry } from './ShortcutRegistry'

it('shows a modified click as a pointer chord in shortcut references', () => {
  const registry = new ShortcutRegistry()
  registry.register({
    id: 'model3d.mesh.testClick', label: 'Test click', contexts: ['model3d'],
    binding: { type: 'gesture', gesture: 'click', button: 'left', modifiers: ['meta', 'shift'] },
  })

  expect(registry.displayString('model3d.mesh.testClick', true)).toBe('⌘ + Shift + Left click')
  expect(registry.displayString('model3d.mesh.testClick')).toBe('Ctrl + Shift + Left click')
})
