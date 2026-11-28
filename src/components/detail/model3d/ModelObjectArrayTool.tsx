import { useEffect, useMemo, useState } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import { defaultModelArrayPattern } from '@/lib/model3d/modeling/object-tools/modelArrayPattern'
import { prepareModelObjectArray, type ModelObjectArrayPlan } from '@/lib/model3d/modeling/object-tools/modelObjectArray'
import { modelMeasurement } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelArrayFields } from './ModelArrayFields'

/** Object Array's runtime-only plan/controls. Preview has matrices/outlines but
 * no object IDs, copied mesh payloads or source writes. Apply delegates once to
 * the native command; Cancel/Escape and source/selection changes drop the plan.
 * Only admitted counts can Apply. Uses M02's same pattern/unit inspector. */
export function ModelObjectArrayTool({ data, objectIds, disabled, open, onOpenChange, onPause, onApply, onPreview }: {
  data: Model3DData; objectIds: readonly string[]; disabled?: string; open: boolean; onOpenChange(open: boolean): void; onPause(): void
  onApply(settings: Readonly<Record<string, unknown>>): boolean; onPreview(plan?: ModelObjectArrayPlan): void
}) {
  const [settings, setSettings] = useState<Readonly<Record<string, unknown>>>({ ...defaultModelArrayPattern, space: 'world' })
  const key = JSON.stringify(objectIds)
  const prepared = useMemo<{ plan?: ModelObjectArrayPlan; error?: string }>(() => {
    if (!open || disabled) return {}
    try { return { plan: prepareModelObjectArray(data, JSON.parse(key) as string[], settings) } }
    catch (error) { return { error: error instanceof Error ? error.message : String(error) } }
  }, [data, key, settings, open, disabled])
  // Scope changes dismiss the preview. The owning pane also opens it from the scene menu.
  useEffect(() => { onOpenChange(false) }, [data, key, onOpenChange])
  useEffect(() => { onPreview(open ? prepared.plan : undefined); return () => onPreview(undefined) }, [open, prepared.plan, onPreview])
  return <div className="pointer-events-auto relative text-xs text-slate-200" onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); onOpenChange(false) }
  }}>
    <button type="button" disabled={!!disabled} title={disabled ?? 'Array selected native objects'} aria-expanded={open}
      className="rounded border border-slate-600 bg-slate-800 px-2 py-1" onClick={() => { if (!open) onPause(); onOpenChange(!open) }}>Array…</button>
    {open && <section aria-label="Object Array" className="absolute left-0 top-full z-40 mt-1 max-h-[min(65vh,500px)] w-72 space-y-3 overflow-y-auto rounded border border-slate-600 bg-[#101b2d] p-3 shadow-xl">
      <h3 className="font-semibold text-cyan-200">Object Array · independent copies</h3>
      <ModelArrayFields settings={settings} measure={modelMeasurement(data)} onChange={patch => setSettings(current => ({ ...current, ...patch }))} />
      <label className="flex items-center justify-between">Axes<select aria-label="Array axes" value={String(settings.space)} className="rounded border border-slate-600 bg-slate-800 p-1" onChange={event => setSettings(current => ({ ...current, space: event.target.value }))}>
        <option value="world">World</option><option value="local">Primary object local</option></select></label>
      <p>Source included · {prepared.plan?.newObjects ?? 0} new objects · 16 object limit</p>
      <p className="text-slate-400">Wire bounds preview · existing source pose</p>
      {prepared.error && <p role="alert" className="text-amber-200">{prepared.error}</p>}
      <div className="flex gap-2"><button type="button" disabled={!prepared.plan?.newObjects} className="rounded border border-sky-500 bg-sky-900 px-3 py-1 disabled:opacity-40"
        onClick={() => { if (prepared.plan && onApply({ ...prepared.plan.pattern, space: prepared.plan.space })) onOpenChange(false) }}>Apply Array</button>
        <button type="button" className="rounded border border-slate-600 px-3 py-1" onClick={() => onOpenChange(false)}>Cancel Array</button></div>
    </section>}
  </div>
}
