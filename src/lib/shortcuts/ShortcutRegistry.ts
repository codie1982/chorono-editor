import type { ShortcutDefinition, ShortcutContext, GestureBinding, KeyBinding } from './ShortcutDefinition'

/** Format a pointer chord for shortcut lists on Mac and other platforms. */
function gestureLabel(binding: GestureBinding, isMac: boolean): string {
  const labels = { shift: 'Shift', alt: isMac ? '⌥' : 'Alt', ctrl: 'Ctrl', meta: isMac ? '⌘' : 'Ctrl' }
  const modifiers = binding.modifiers?.map(modifier => labels[modifier]) ?? []
  const fingers = binding.fingers ? `${binding.fingers === 2 ? 'Two' : 'One'}-finger ` : ''
  const button = binding.button ? `${binding.button[0].toUpperCase()}${binding.button.slice(1)} ` : ''
  const actions = {
    click: `${button}click`, drag: `${fingers}${button}drag`,
    scroll: binding.fingers ? `${fingers}scroll` : 'Wheel',
    pinch: 'Pinch', rotate: 'Two-finger rotate',
  }
  return [...modifiers, actions[binding.gesture]].join(' + ')
}

export class ShortcutRegistry {
  private shortcuts: Map<string, ShortcutDefinition> = new Map()
  private overrides: Readonly<Record<string, KeyBinding>> = {}
  private listeners = new Set<() => void>()
  private version = 0

  /** Subscribe to binding edits. The version is local to this window. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  bindingVersion = () => this.version

  register(def: ShortcutDefinition): void {
    this.shortcuts.set(def.id, def)
  }

  registerAll(defs: ShortcutDefinition[]): void {
    for (const def of defs) this.register(def)
  }

  /** Install defaults without replacing explicit registrations. A new default
   * conflicting with a prior binding in an overlapping/global context stays unassigned;
   * the visible command remains usable. No saved preference is silently reset. */
  registerDefaults(definitions: ShortcutDefinition[]): void {
    // Compare with prior registrations, not defaults from this same batch:
    // intentional context overrides (canvas nudge vs global frame step) remain.
    const previous = this.getAll()
    for (const definition of definitions) {
      if (this.shortcuts.has(definition.id)) continue
      const binding = definition.binding
      const conflict = binding.type === 'keyboard' && previous.some(existing => existing.binding.type === 'keyboard'
        && (existing.contexts.includes('global') || definition.contexts.includes('global') || existing.contexts.some(context => definition.contexts.includes(context)))
        && existing.binding.key === binding.key && !!existing.binding.meta === !!binding.meta
        && !!existing.binding.shift === !!binding.shift && !!existing.binding.alt === !!binding.alt)
      if (!conflict) this.register(definition)
    }
  }

  getAll(): ShortcutDefinition[] {
    return Array.from(this.shortcuts.keys(), id => this.getById(id)!)
  }

  getById(id: string): ShortcutDefinition | undefined {
    const item = this.shortcuts.get(id), binding = this.overrides[id]
    return item && binding ? { ...item, binding } : item
  }

  /** Replace profile bindings atomically. Defaults in independent contexts
   * may share keys. Overrides must be unique within overlapping contexts. */
  replaceBindings(overrides: Readonly<Record<string, KeyBinding>>): void {
    for (const [id, binding] of Object.entries(overrides)) {
      const definition = this.shortcuts.get(id)
      if (definition?.binding.type !== 'keyboard') throw new Error('This shortcut cannot be changed.')
      for (const other of Array.from(this.shortcuts.values())) {
        if (other.id === id || !definition.contexts.some(context => context === 'global' || other.contexts.includes('global') || other.contexts.includes(context))) continue
        const key = overrides[other.id] ?? other.binding
        if (key.type === 'keyboard' && key.key === binding.key && !!key.meta === !!binding.meta && !!key.shift === !!binding.shift && !!key.alt === !!binding.alt) {
          throw new Error(`This key is already assigned to ${other.label}.`)
        }
      }
    }
    this.overrides = { ...overrides }
    this.version++
    this.listeners.forEach(listener => listener())
  }

  getByContext(context: ShortcutContext): ShortcutDefinition[] {
    return this.getAll().filter(
      (d) => d.contexts.includes(context) || d.contexts.includes('global'),
    )
  }

  /** Find a matching shortcut id for a keyboard event in the given context.
   *  Returns the first match; context-specific bindings are checked before global. */
  resolve(event: KeyboardEvent, activeContext: ShortcutContext): string | null {
    const key = event.key.toLowerCase()
    const meta = event.metaKey || event.ctrlKey
    const shift = event.shiftKey
    const alt = event.altKey

    // Context-specific first, then global fallback
    const candidates = [
      ...this.getAll().filter(
        (d) => d.contexts.includes(activeContext) && !d.contexts.includes('global'),
      ),
      ...this.getAll().filter((d) => d.contexts.includes('global')),
    ]

    for (const def of candidates) {
      if (def.binding.type !== 'keyboard') continue
      const b = def.binding as KeyBinding
      if (
        b.key === key &&
        !!b.meta === meta &&
        !!b.shift === shift &&
        !!b.alt === alt
      ) {
        return def.id
      }
    }
    return null
  }

  /** Return a human-readable key or pointer chord, or empty text for an unbound ID. */
  displayString(id: string, isMac = false): string {
    const def = this.getById(id)
    if (!def) return ''
    if (def.binding.type === 'gesture') return gestureLabel(def.binding, isMac)
    const b = def.binding
    const parts: string[] = []
    if (b.meta) parts.push(isMac ? '⌘' : 'Ctrl')
    if (b.shift) parts.push(isMac ? '⇧' : 'Shift')
    if (b.alt) parts.push(isMac ? '⌥' : 'Alt')
    parts.push(b.key === ' ' ? 'Space' : b.key.length === 1 ? b.key.toUpperCase() : b.key)
    return parts.join(isMac ? '' : ' + ')
  }
}

export const shortcutRegistry = new ShortcutRegistry()
