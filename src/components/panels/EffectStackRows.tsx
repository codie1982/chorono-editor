'use client'
import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import { useId } from 'react'
import type { Layer } from '@/lib/types'
import { canEditLayerEffects, type EffectEdit } from '@/lib/editor/appearance/appearanceCommands'
import { effectLabel, EffectSettings } from './LayerEffectsPanel'
import { EditIconButton } from '../editorGeometry/EditIconButton'
import { ModifierActionIcon } from '../editorGeometry/ModifierActionIcon'

const rowDrag = 'application/x-chorono-effect-row'
const action = 'border-transparent bg-transparent hover:bg-slate-700'

/** Stack rows share the active layer's effect ordering, enabled flags and
 * settings. Expanded rows use the same settings adapter as Quick Appearance. */
export function EffectStackRows({ layer, layers, selectedId, onEdit, onSelect, disabled: unavailable }: {
  layer: Layer; layers?:readonly Layer[]; selectedId?: string; onEdit(edit: EffectEdit): void; onSelect(id: string): void; disabled?: boolean
}) {
  const rows = layer.effectsChain ?? []
  const panelId = useId()
  if (!rows.length) return null
  const disabled = unavailable || !canEditLayerEffects(layer)
  const move = (from: number, to: number) => {
    if (disabled || from < 0 || to < 0 || from === to || to >= rows.length) return
    onEdit({ kind: 'move', id: rows[from].id, index: to })
  }
  return <section className="space-y-1.5" aria-label="Layer effects stack">
    <h3 className="text-xs font-semibold">Effects</h3>
    {rows.map((effect, index) => {
      const name = effectLabel(effect.type)
      const expanded = selectedId === effect.id
      const settingsId = panelId + '-effect-' + index
      return <div key={effect.id} className={`flex flex-wrap items-center rounded border px-1 ${selectedId === effect.id ? 'border-sky-400 bg-sky-950' : 'border-slate-700 bg-slate-900'}`}
        onDragOver={event => { if (!disabled && event.dataTransfer.types.includes(rowDrag)) event.preventDefault() }}
        onDrop={event => {
          event.preventDefault()
          const id = event.dataTransfer.getData(rowDrag)
          move(rows.findIndex(row => row.id === id), index)
        }}>
        <CheckboxControl aria-label={`Enable ${name}`} className="m-1 accent-blue-500" checked={effect.enabled} disabled={disabled}
          onChange={event => onEdit({ kind: 'update', id: effect.id, enabled: event.target.checked })} />
        <button type="button" aria-expanded={expanded} aria-controls={expanded ? settingsId : undefined} draggable={!disabled}
          onDragStart={event => { event.dataTransfer.setData(rowDrag, effect.id); event.dataTransfer.effectAllowed = 'move' }}
          className="min-h-8 min-w-16 flex-1 break-words px-1 text-left focus-visible:outline focus-visible:outline-sky-300"
          onClick={() => onSelect(effect.id)}>Effect · {name}</button>
        <div className="ml-auto flex gap-0.5">
          <EditIconButton label={`Move ${name} up`} className={action} icon={<ModifierActionIcon action="up" />}
            disabled={disabled || index === 0} onClick={() => move(index, index - 1)} />
          <EditIconButton label={`Move ${name} down`} className={action} icon={<ModifierActionIcon action="down" />}
            disabled={disabled || index === rows.length - 1} onClick={() => move(index, index + 1)} />
          <EditIconButton label={`Remove ${name}`} className={action} icon={<ModifierActionIcon action="remove" />}
            disabled={disabled} onClick={() => onEdit({ kind: 'remove', id: effect.id })} />
        </div>
        {expanded && <fieldset id={settingsId} aria-label={`${name} settings`} disabled={disabled} className="min-w-0 basis-full space-y-2 border-t border-slate-700 px-2 pb-2 pt-2">
          <EffectSettings layers={layers} effect={effect} onChange={params => { if (!disabled) onEdit({ kind: 'update', id: effect.id, params }) }} />
        </fieldset>}
      </div>
    })}
  </section>
}
