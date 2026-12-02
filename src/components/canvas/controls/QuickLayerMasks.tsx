'use client'
import type { Layer } from '@/lib/types'
import ScrubInput from '@/components/inputs/ScrubInput'
import { canEditLayerEffects, type MaskEdit } from '@/lib/editor/appearance/appearanceCommands'

const selectClass = 'min-w-0 w-full rounded border border-slate-600 bg-slate-900 p-1 text-xs'

/** Editor for the existing ordered 2D silhouette masks. This surface owns no
 * raster assets; every change uses the layer's normal history boundary. */
export function QuickLayerMasks({ layer, layers, onEdit }: { layer: Layer; layers: readonly Layer[]; onEdit(edit: MaskEdit): void }) {
  if (!canEditLayerEffects(layer)) return null
  const masks = layer.masks ?? []
  const candidates = layers.filter(item => item.id !== layer.id && item.type !== 'audio')
  return <details className="min-w-0 border-t border-slate-700 pt-2">
    <summary className="cursor-pointer">Masks{masks.length > 0 ? ` (${masks.length})` : ''}</summary>
    <div className="mt-2 space-y-2">
      <select aria-label="Add silhouette mask" className={selectClass} value="" onChange={event => {
        const maskLayerId = event.target.value
        if (maskLayerId) onEdit({ kind: 'add', id: 'mask_' + crypto.randomUUID(), maskLayerId })
      }}>
        <option value="">Add mask from layer…</option>
        {candidates.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
      </select>
      {masks.map(mask => {
        const patch = (value: Partial<Omit<typeof mask, 'id'>>) => onEdit({ ...value, kind: 'update', id: mask.id })
        const label = layers.find(item => item.id === mask.maskLayerId)?.name ?? 'Missing layer'
        return <div key={mask.id} role="group" aria-label={`Mask ${label}`} className="space-y-1.5 rounded border border-slate-700 p-2">
          <div className="flex justify-between gap-1"><span className="truncate">{label}</span>
            <button type="button" aria-label={`Remove mask ${label}`} onClick={() => onEdit({ kind: 'remove', id: mask.id })}>×</button></div>
          <label className="quick-appearance-field">Mask mode<select value={mask.mode} className={selectClass}
            onChange={event => patch({ mode: event.target.value as typeof mask.mode })}>
            <option value="add">Add</option><option value="subtract">Subtract</option><option value="intersect">Intersect</option>
          </select></label>
          <div className="quick-appearance-field">Opacity<ScrubInput fieldLabel="Mask opacity" min={0} max={1} step={0.05} resetValue={1}
            value={mask.opacity ?? 1} onChange={opacity => patch({ opacity })} /></div>
          <div className="quick-appearance-field">Feather (px)<ScrubInput fieldLabel="Mask feather" min={0} max={50} resetValue={0}
            value={mask.feather ?? 0} onChange={feather => patch({ feather })} /></div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!mask.inverted}
            onChange={event => patch({ inverted: event.target.checked })} />Invert</label>
        </div>
      })}
    </div>
  </details>
}
