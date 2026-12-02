'use client'
import type { Layer } from '@/lib/types'
import { canEditLayerEffects, type EffectEdit } from '@/lib/editor/appearance/appearanceCommands'
import { effectLabel } from './LayerEffectsPanel'

const rowDrag = 'application/x-chorono-effect-row'
const action = 'min-h-8 min-w-7 rounded text-slate-300 hover:bg-slate-700 focus-visible:outline focus-visible:outline-sky-300 disabled:opacity-30'

/** Stack rows share the layer's real effect ordering and enabled flags. Drag
 * and arrow controls use the same insertion logic and a single source edit. */
export function EffectStackRows({ layer, selectedId, onEdit, onSelect }: {
  layer: Layer; selectedId?: string; onEdit(edit: EffectEdit): void; onSelect(id: string): void
}) {
  const rows = layer.effectsChain ?? []
  if (!rows.length) return null
  const disabled = !canEditLayerEffects(layer)
  const move = (from: number, to: number) => {
    if (disabled || from < 0 || to < 0 || from === to || to >= rows.length) return
    onEdit({ kind: 'move', id: rows[from].id, index: to })
  }
  return <section className="space-y-1.5" aria-label="Layer effects stack">
    <h3 className="text-xs font-semibold">Effects</h3>
    {rows.map((effect, index) => {
      const name = effectLabel(effect.type)
      return <div key={effect.id} className={`flex flex-wrap items-center rounded border px-1 ${selectedId === effect.id ? 'border-sky-400 bg-sky-950' : 'border-slate-700 bg-slate-900'}`}
        onDragOver={event => { if (!disabled && event.dataTransfer.types.includes(rowDrag)) event.preventDefault() }}
        onDrop={event => {
          event.preventDefault()
          const id = event.dataTransfer.getData(rowDrag)
          move(rows.findIndex(row => row.id === id), index)
        }}>
        <input type="checkbox" aria-label={`Enable ${name}`} className="m-1 accent-blue-500" checked={effect.enabled} disabled={disabled}
          onChange={event => onEdit({ kind: 'update', id: effect.id, enabled: event.target.checked })} />
        <button type="button" aria-pressed={selectedId === effect.id} draggable={!disabled}
          onDragStart={event => { event.dataTransfer.setData(rowDrag, effect.id); event.dataTransfer.effectAllowed = 'move' }}
          className="min-h-8 min-w-24 flex-1 px-1 text-left focus-visible:outline focus-visible:outline-sky-300"
          onClick={() => onSelect(effect.id)}>Effect · {name}</button>
        <button type="button" aria-label={`Move ${name} up`} className={action} disabled={disabled || index === 0} onClick={() => move(index, index - 1)}>↑</button>
        <button type="button" aria-label={`Move ${name} down`} className={action} disabled={disabled || index === rows.length - 1} onClick={() => move(index, index + 1)}>↓</button>
        <button type="button" aria-label={`Remove ${name}`} className={action} disabled={disabled} onClick={() =>
          onEdit({ kind: 'remove', id: effect.id })}>×</button>
      </div>
    })}
  </section>
}
