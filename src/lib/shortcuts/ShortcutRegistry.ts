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
    return Array.from(this.shortcuts.values())
  }

  getById(id: string): ShortcutDefinition | undefined {
    return this.shortcuts.get(id)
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
    const def = this.shortcuts.get(id)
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
