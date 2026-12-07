import { expect, it } from 'vitest'
import { shortcutRegistry } from '../../shortcuts'
import { uvAtlasShortcutId } from './uvAtlasShortcuts'

it('resolves transforms and component commands only in the focused UV layout', () => {
  const event = (key: string, init: Partial<KeyboardEvent> = {}) => ({
    key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...init,
  }) as KeyboardEvent
  for (const [key, action] of [['W', 'move'], ['E', 'rotate'], ['R', 'scale'], ['3', 'face']] as const) {
    const id = uvAtlasShortcutId(action)
    expect(shortcutRegistry.resolve(event(key), 'modelUv')).toBe(id)
    expect(shortcutRegistry.resolve(event(key), 'model3d')).not.toBe(id)
    expect(shortcutRegistry.resolve(event(key), 'canvas')).not.toBe(id)
  }
  expect(shortcutRegistry.resolve(event('P', { shiftKey: true }), 'modelUv')).toBe(uvAtlasShortcutId('unpin'))
  expect(shortcutRegistry.displayString(uvAtlasShortcutId('rotate'))).toBe('E')
})
