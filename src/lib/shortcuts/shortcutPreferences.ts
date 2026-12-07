import { shortcutRegistry } from './ShortcutRegistry'
import type { KeyBinding } from './ShortcutDefinition'

export const editableShortcutIds = ['model3d.nav.sceneCameras', 'model3d.nav.createCamera'] as const
const storageKey = 'chorono.keyboardBindings.v1'
let overrides: Record<string, KeyBinding> = {}

/** Normalize the same modifier and key convention used by registry dispatch. */
export function editableKeyBinding(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>): KeyBinding | undefined {
  const key = event.key.toLowerCase()
  if (!/^(?:[a-z0-9]|f(?:[1-9]|1[0-2]))$/.test(key)) return undefined
  return { type: 'keyboard', key, meta: event.metaKey || event.ctrlKey, shift: event.shiftKey, alt: event.altKey }
}

/** Load profile preferences when defaults are available and sync peer windows. */
export function initializeShortcutPreferences() {
  if (typeof window === 'undefined') return
  const load = (raw: string | null) => {
    const next: Record<string, KeyBinding> = {}
    try {
      const values = JSON.parse(raw ?? '{}')
      for (const id of editableShortcutIds) {
        const item = values?.[id]
        if (item?.type !== 'keyboard' || typeof item.key !== 'string') continue
        const binding = editableKeyBinding({ key: item.key, metaKey: item.meta === true, ctrlKey: false, shiftKey: item.shift === true, altKey: item.alt === true })
        if (binding) next[id] = binding
      }
      shortcutRegistry.replaceBindings(next)
      overrides = next
    } catch { /* Keep the last usable preferences when a profile is invalid. */ }
  }
  try { load(window.localStorage.getItem(storageKey)) } catch { /* Storage may be unavailable. */ }
  window.addEventListener('storage', event => { if (event.key === storageKey) load(event.newValue) })
}

/** Update one profile binding or revert it to its shipped default. */
export function saveShortcutPreference(id: string, binding?: KeyBinding) {
  if (!editableShortcutIds.some(candidate => candidate === id)) throw new Error('This shortcut cannot be changed.')
  const next = { ...overrides }
  if (binding) next[id] = binding
  else delete next[id]
  shortcutRegistry.replaceBindings(next)
  try { window.localStorage.setItem(storageKey, JSON.stringify(next)) }
  catch {
    shortcutRegistry.replaceBindings(overrides)
    throw new Error('Could not save keyboard shortcuts.')
  }
  overrides = next
}
