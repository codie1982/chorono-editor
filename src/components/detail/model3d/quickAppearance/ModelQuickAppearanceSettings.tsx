'use client'

import { useEffect, useState } from 'react'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'
import type { PolySelectionMode } from '@/lib/model3d/modeling/poly/editSelection'
import { modelMeshToolCatalog, type MeshTool } from '../modelMeshTools'

export type QuickAppearanceMode = Exclude<PolySelectionMode, 'object'>
type QuickCommand = MeshTool | 'soft-selection'
const key = 'chorono.model3d.quick-appearance.v1'
const defaultCommands = {
  vertex: ['target-weld', 'soft-selection'], edge: ['connect-edges', 'chamfer-edges', 'fillet-edges', 'soft-selection'],
  polygon: ['extrude-face', 'bevel-face', 'inset-face', 'soft-selection'],
  border: ['extrude-boundary', 'cap-border', 'soft-selection'], element: ['detach-element', 'soft-selection'],
} satisfies Record<QuickAppearanceMode, QuickCommand[]>

type QuickPreferences = { enabled: boolean; commands: Record<QuickAppearanceMode, QuickCommand[]> }

/** Include control groups alongside the real actions available for this mode. */
function commandOptions(mode: QuickAppearanceMode): { id: QuickCommand; label: string }[] {
  return [...modelMeshToolCatalog[mode].map(({ tool, label }) => ({ id: tool, label })), { id: 'soft-selection', label: 'Soft Selection' }]
}

/** Restore independently validated component command lists from the profile. */
function readPreferences(): QuickPreferences {
  const defaults = { enabled: true, commands: defaultCommands }
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!saved || typeof saved !== 'object') return defaults
    const commands: QuickPreferences['commands'] = { ...defaultCommands }
    for (const { mode } of meshModeShortcuts) {
      const list: unknown = saved.commands?.[mode]
      if (!Array.isArray(list)) continue
      const allowed = new Set(commandOptions(mode).map(item => item.id))
      commands[mode] = Array.from(new Set(list.filter((id): id is QuickCommand => allowed.has(id))))
    }
    return { enabled: typeof saved.enabled === 'boolean' ? saved.enabled : true, commands }
  } catch { return defaults }
}

/** Keep viewport quick controls as local profile data for all 3D scenes. */
export function useModelQuickAppearancePreferences() {
  const [preferences, setPreferences] = useState(readPreferences)
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(preferences)) } catch { /* Keep session preferences available. */ }
  }, [preferences])
  return {
    preferences,
    setEnabled: (enabled: boolean) => setPreferences(current => ({ ...current, enabled })),
    setCommands: (mode: QuickAppearanceMode, commands: QuickCommand[]) =>
      setPreferences(current => ({ ...current, commands: { ...current.commands, [mode]: commands } })),
  }
}

export type ModelQuickAppearanceProfile = ReturnType<typeof useModelQuickAppearancePreferences>

/** Configure the available quick actions independently per mesh selection mode. */
export function ModelQuickAppearanceSettings({ profile }: { profile: ModelQuickAppearanceProfile }) {
  const [mode, setMode] = useState<QuickAppearanceMode>('polygon')
  const commands = profile.preferences.commands[mode], options = commandOptions(mode)
  return <div className="space-y-2">
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={profile.preferences.enabled} onChange={event => profile.setEnabled(event.target.checked)} />
      Show Edit Mesh Quick Appearance
    </label>
    <label className="flex flex-wrap items-center gap-2">Component
      <select className="min-h-8 rounded border border-slate-600 bg-slate-800 px-2" value={mode} onChange={event => {
        const next = meshModeShortcuts.find(item => item.mode === event.target.value)?.mode
        if (next) setMode(next)
      }}>{meshModeShortcuts.map(item => <option key={item.mode} value={item.mode}>{item.label}</option>)}</select>
    </label>
    <label className="flex flex-wrap items-center gap-2">Add quick control
      <select className="min-h-8 rounded border border-slate-600 bg-slate-800 px-2" value="" onChange={event => {
        const id = options.find(option => option.id === event.target.value)?.id
        if (id && !commands.includes(id)) profile.setCommands(mode, [...commands, id])
      }}>
        <option value="">Choose a control…</option>
        {options.filter(item => !commands.includes(item.id)).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    <ol aria-label="Quick controls" className="space-y-1">
      {commands.map((id, index) => {
        const label = options.find(option => option.id === id)?.label
        if (!label) return null
        const move = (target: number) => {
          const next = [...commands]
          const other = next[target]
          next[target] = id
          next[index] = other
          profile.setCommands(mode, next)
        }
        return <li key={id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 py-1">
          <span>{label}</span><div className="desktop-preferences-actions">
            <button type="button" className="desktop-project-button" disabled={index === 0} aria-label={`Move ${label} earlier`} onClick={() => move(index - 1)}>↑</button>
            <button type="button" className="desktop-project-button" disabled={index === commands.length - 1}
              aria-label={`Move ${label} later`} onClick={() => move(index + 1)}>↓</button>
            <button type="button" className="desktop-project-button" aria-label={`Remove ${label}`}
              onClick={() => profile.setCommands(mode, commands.filter(item => item !== id))}>Remove</button>
          </div>
        </li>
      })}
    </ol>
  </div>
}
