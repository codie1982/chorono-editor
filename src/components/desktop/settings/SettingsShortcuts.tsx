'use client'

import { useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { modelWorkspaces } from '@/components/detail/model3d/modelWorkspaces'
import { shortcutRegistry, type GestureBinding, type ShortcutContext } from '@/lib/shortcuts'
import { editableKeyBinding, editableShortcutIds, saveShortcutPreference } from '@/lib/shortcuts/shortcutPreferences'

const contextLabels: Record<ShortcutContext, string> = {
  global: 'Editor', canvas: '2D viewport', timeline: 'Timeline', graphEditor: 'Graph editor',
  splineEdit: 'Spline editing', textEdit: 'Text editing', layerPanel: 'Layers',
  assetLibrary: 'Assets', preview: 'Preview', model3d: '3D viewport', model3dEdge: '3D edge editing', modelUv: 'UV Layout',
}

type ShortcutRow = { id: string; label: string; key: string; scopes: string; description?: string }

const workspaceCommands: ShortcutRow[] = modelWorkspaces.flatMap(item => 'shortcut' in item
  ? [{ id: `workspace-${item.id}`, label: `Open ${'navigationLabel' in item ? item.navigationLabel : item.label}`,
      key: `⌘${item.shortcut}`, scopes: 'navigationLabel' in item ? '3D scene · UVW Map' : '3D scene' }] : [])

const modifiers = { shift: 'Shift', meta: '⌘', alt: 'Option', ctrl: 'Ctrl' } as const
const selectionScopes: Record<string, string> = {
  'model3d.mesh.chamfer': 'Edge · Selected edge drag', 'model3d.mesh.fillet': 'Edge · Selected edge drag',
  'model3d.mesh.extrude': 'Face · Selected face drag', 'model3d.mesh.bevel': 'Face · Selected face drag',
  'model3d.mesh.ringLoop': 'Edge · Second edge', 'model3d.mesh.connect': 'Edge · Selected edges',
  'model3d.mesh.increase': 'Edge · Active tool preview', 'model3d.mesh.decrease': 'Edge · Active tool preview',
  'model3d.mesh.edgeWheel': 'Edge · Active tool preview',
}

/** Present the same pointer modifiers and gesture kind used by the registry. */
function formatGesture(binding: GestureBinding) {
  const gesture = binding.gesture === 'scroll' ? 'Wheel'
    : binding.gesture[0].toUpperCase() + binding.gesture.slice(1)
  const button = binding.button && binding.button !== 'left' ? `${binding.button} ` : ''
  return [...(binding.modifiers ?? []).map(modifier => modifiers[modifier]), button + gesture].join(' + ')
}

/** Search keyboard and pointer bindings, with mesh selection's active context
 * shown separately from workspace navigation and editable camera commands. */
export function SettingsShortcuts() {
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string>()
  const [message, setMessage] = useState<{ error: boolean; text: string }>()
  useSyncExternalStore(shortcutRegistry.subscribe, shortcutRegistry.bindingVersion, () => 0)
  /** Record on the focused control so the open workspace cannot act on the key. */
  function record(event: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (editing !== id || event.key === 'Tab') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') { setEditing(undefined); return }
    const binding = editableKeyBinding(event.nativeEvent)
    if (!binding || event.repeat) return
    try { saveShortcutPreference(id, binding); setEditing(undefined); setMessage({ error: false, text: 'Shortcut saved.' }) }
    catch (error) { setMessage({ error: true, text: (error as Error).message }) }
  }
  const rows = shortcutRegistry.getAll().map(item => ({
    id: item.id, label: item.label,
    key: item.binding.type === 'gesture' ? formatGesture(item.binding) : shortcutRegistry.displayString(item.id, true),
    scopes: selectionScopes[item.id] ?? (item.id.startsWith('model3d.mesh.mode.') ? 'Selected 3D mesh'
      : item.contexts.map(context => contextLabels[context]).join(', ')),
    description: item.description,
  }))
  const search = query.trim().toLowerCase()
  const visible = [...rows, ...workspaceCommands].filter(row => `${row.label} ${row.scopes} ${row.key}`.toLowerCase().includes(search))
  const selected = visible.filter(row => row.id.startsWith('model3d.mesh.'))
  const other = visible.filter(row => !row.id.startsWith('model3d.mesh.'))
  const list = (items: typeof visible) => <dl className="desktop-preferences-shortcuts">
    {items.map(row => <div key={row.id}><dt>{row.label}<small>{row.scopes}</small>
      {row.description && <small>{row.description}</small>}</dt><dd>
      <kbd>{row.key}</kbd>
      {editableShortcutIds.some(id => id === row.id) && <span className="desktop-shortcut-edit">
        <button type="button" aria-label={`Change shortcut for ${row.label}`} aria-pressed={editing === row.id}
          onClick={() => { setEditing(editing === row.id ? undefined : row.id); setMessage(undefined) }}
          onBlur={() => setEditing(undefined)} onKeyDown={event => record(event, row.id)}>
          {editing === row.id ? 'Press a key…' : 'Change'}
        </button>
        <button type="button" aria-label={`Reset shortcut for ${row.label}`} onClick={() => {
          try { saveShortcutPreference(row.id); setMessage({ error: false, text: 'Default shortcut restored.' }) }
          catch (error) { setMessage({ error: true, text: (error as Error).message }) }
        }}>Reset</button>
      </span>}
    </dd></div>)}
  </dl>
  return <>
    <label className="desktop-preferences-search">Search shortcuts
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} />
    </label>
    {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    {selected.length > 0 && <section aria-label="Selection Shortcuts"><h4>Selection Shortcuts</h4>{list(selected)}</section>}
    {other.length > 0 && list(other)}
    {visible.length === 0 && <p role="status">No matching shortcuts.</p>}
  </>
}
