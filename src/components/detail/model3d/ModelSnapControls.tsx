import { useEffect, useRef } from 'react'
import type { ModelSnapTargets } from '@/lib/model3d/modeling/object-tools/collectModelSnapTargets'

export interface ModelSnapSettings extends ModelSnapTargets { enabled: boolean; grid: boolean; angle: boolean; scale: boolean }
export const defaultModelSnap: ModelSnapSettings = { enabled: false, grid: true, origins: true, vertices: true, midpoints: true, angle: true, scale: true }

/** Pane-local precision controls. They never enter source JSON/Undo or output;
 * numeric property entry remains exact. Grid uses the scene's physical base
 * step; angle15°/scale5% use the shared scalar rounding rule. */
export function ModelSnapControls({ settings, onChange, disabled, open, onOpenChange }: {
  settings: ModelSnapSettings; onChange(value: ModelSnapSettings): void; disabled?: boolean
  open: boolean; onOpenChange(open: boolean): void
}) {
  const details = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (open) details.current?.querySelector<HTMLElement>('input:not(:disabled)')?.focus({ preventScroll: true })
  }, [open])
  return <details ref={details} open={open} onToggle={event => onOpenChange(event.currentTarget.open)}
    onKeyDown={event => {
      if (!open || event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onOpenChange(false)
      details.current?.querySelector('summary')?.focus({ preventScroll: true })
    }}
    className="pointer-events-auto text-xs text-slate-200">
    <summary role="button" className="cursor-pointer rounded border border-slate-600 bg-slate-800 px-2 py-1">Snap {settings.enabled ? 'On' : 'Off'}</summary>
    <fieldset disabled={disabled} aria-label="3D Snap" className="absolute left-0 top-full z-40 mt-1 w-48 space-y-2 rounded border border-slate-600 bg-[#101b2d] p-3 shadow-xl">
      {([['enabled', 'Enable 3D Snap'], ['grid', 'Grid'], ['origins', 'Object origins'], ['vertices', 'Visible vertices'], ['midpoints', 'Visible edge midpoints'], ['angle', 'Angle · 15°'], ['scale', 'Scale · 5%']] as const).map(([key, label]) =>
        <label key={key} className="flex items-center gap-2"><input type="checkbox" aria-label={label} checked={settings[key]} onChange={event => onChange({ ...settings, [key]: event.target.checked })} />{label}</label>)}
      <p className="text-slate-400">10 px acquisition · axis alignment</p>
      {disabled && <p>Finish the current edit before changing Snap.</p>}
    </fieldset>
  </details>
}
