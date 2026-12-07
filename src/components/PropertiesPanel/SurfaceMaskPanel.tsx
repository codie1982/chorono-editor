'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { SurfaceMaskController } from '@/lib/mesh2d/surfaceMask/controller'
import { surfaceMaskSourceKey } from '@/lib/mesh2d/surfaceMask/bake'
import { readSurfaceMaskAsset, surfaceMaskGeometryKey } from '@/lib/mesh2d/surfaceMask/codec'
import type { SurfaceMaskLook, SurfaceMaskRecipe } from '@/lib/mesh2d/surfaceMask/types'
import ScrubInput from '../inputs/ScrubInput'
import { SurfaceMaskPreview } from './SurfaceMaskPreview'

const control = 'w-full min-w-0 rounded border border-slate-600 bg-slate-900 px-2 py-1.5 text-xs focus-visible:outline-sky-300 disabled:opacity-40'
const rules: [SurfaceMaskRecipe['rule'], string][] = [
  ['distance', 'Distance trail'], ['follow', 'Follow source'], ['particleProjection', 'Particle projection'], ['particleHit', 'Particle hit'],
]

function initialRecipe(layer: Layer, duration: number): SurfaceMaskRecipe {
  return layer.surfaceMask2d?.recipe ?? { sourceId: '', rule: 'distance', startMs: 0, endMs: Math.min(60_000, duration),
    sizePx: 48, spacingPx: 12, strength: .7, dryHalfLifeMs: 0, resolution: 256 }
}

/** Receiver controls with an unpublished recipe and explicit preview/apply.
 * All numeric edits use the editor's scrub field and support keyboard entry. */
export function SurfaceMaskPanel({ layer, scene, timeMs, controller, onOpen, onChange, onPick, pickedSource, disabled = false }: {
  layer: Layer; scene: ChronoScene; timeMs: number; controller: SurfaceMaskController
  onPick?(layerId: string, particle: boolean): void; pickedSource?: { sourceId: string }
  onOpen(layerId: string): void; onChange(layer: Layer): void; disabled?: boolean
}) {
  const [recipe, setRecipe] = useState(() => initialRecipe(layer, scene.composition.durationMs))
  useEffect(() => { if (pickedSource) setRecipe(current => ({ ...current, sourceId: pickedSource.sourceId })) }, [pickedSource])
  const [look, setLook] = useState<SurfaceMaskLook>(() => layer.surfaceMask2d?.look ?? { color: '#3355cc' })
  const [error, setError] = useState('')
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const job = snapshot?.kind === 'meshSurfaceMask' && snapshot.source.ownerId === layer.id ? snapshot : null
  const active = job?.status === 'queued' || job?.status === 'running' || job?.status === 'committing'
  const preview = job?.status === 'preview-ready' && job.preview?.version === 1 ? job.preview : undefined
  const particle = recipe.rule === 'particleHit' || recipe.rule === 'particleProjection'
  const candidates = scene.layers.filter(item => item.id !== layer.id && !item.hidden && (particle ? item.type === 'particleEmitter' : item.type !== 'audio'))
  const binding = layer.surfaceMask2d
  const stale = useMemo(() => {
    if (!binding || !layer.mesh2d) return ''
    try {
      const clip = readSurfaceMaskAsset(scene.assets.find(a => a.id === binding.assetId))
      if (surfaceMaskGeometryKey(layer.mesh2d.geometry) !== clip.geometryKey) return 'Mesh UVs changed. Re-bake the mask.'
      if (surfaceMaskSourceKey(scene, { layerId: layer.id, recipe: binding.recipe }) !== clip.sourceKey) return 'The source changed. Re-bake to update the mask.'
      return ''
    } catch { return 'The mask is unavailable. Prepare a new bake.' }
  }, [binding, layer.mesh2d, layer.id, scene])
  const previewRecipe = preview?.recipe
  const matchesPreview = previewRecipe && Object.keys(recipe).every(key => recipe[key as keyof SurfaceMaskRecipe] === previewRecipe[key as keyof SurfaceMaskRecipe])
  const [preparedLook, setPreparedLook] = useState<SurfaceMaskLook | undefined>()
  const lookMatches = preparedLook?.color === look.color && preparedLook?.textureAssetId === look.textureAssetId
  const patch = (next: Partial<SurfaceMaskRecipe>) => setRecipe(current => ({ ...current, ...next }))
  const number = (key: 'startMs' | 'endMs' | 'sizePx' | 'spacingPx' | 'strength' | 'dryHalfLifeMs' | 'aspect' | 'angleDeg' | 'offsetX' | 'offsetY', title: string, min: number, max: number, step = 1) =>
    <div key={key} className="min-w-0 text-slate-300">{title}
      <ScrubInput fieldLabel={title} value={recipe[key] ?? (key === 'aspect' ? 1 : 0)} min={min} max={max} step={step}
        onChange={value => patch({ [key]: value })} />
    </div>
  return <section aria-label="Dynamic surface mask" className="space-y-2 border-t border-slate-700 pt-3 text-xs">
    <h3 className="font-semibold">Dynamic Surface</h3>
    {binding && <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1.5"><input type="checkbox" disabled={disabled} checked={binding.enabled}
        onChange={event => onChange({ ...layer, surfaceMask2d: { ...binding, enabled: event.target.checked } })} /> Baked mask</label>
      <button type="button" className="rounded border border-slate-600 px-2 py-1" onClick={() => onOpen(layer.id)}>Open UV Mask</button>
      {stale && <p role="alert" className="w-full text-amber-300">{stale}</p>}
    </div>}
    <fieldset disabled={disabled || active} className="grid min-w-0 gap-2">
      <legend className="sr-only">Surface mask settings</legend>
      <label>Preset<select aria-label="Surface mask preset" className={control} value=""
        onChange={event => {
          const preset = event.target.value
          if (preset === 'rain') { patch({ rule:'particleProjection', sourceId:'', dryHalfLifeMs: 900, sizePx: 20, strength:.45, aspect: 1 }); setLook({ color:'#293445' }) }
          else if (preset === 'tire') { patch({ rule:'distance', sourceId:'', dryHalfLifeMs:0, sizePx:34, spacingPx:8, strength:.6, aspect:.48 }); setLook({ color:'#252525' }) }
          else if (preset === 'paint') { patch({ rule:'distance', sourceId:'', dryHalfLifeMs:0, sizePx:48, spacingPx:12, strength:.7, aspect:1 }); setLook({ color:'#3355cc' }) }
        }}><option value="">Choose a preset…</option><option value="paint">Paint</option><option value="rain">Rain</option><option value="tire">Tire Track</option></select></label>
      <label>Write rule<select aria-label="Surface mask write rule" className={control} value={recipe.rule}
        onChange={event => patch({ rule: event.target.value as SurfaceMaskRecipe['rule'], sourceId: '' })}>
        {rules.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>Source<select aria-label="Surface mask source" className={control} value={candidates.some(item => item.id === recipe.sourceId) ? recipe.sourceId : ''}
        onChange={event => patch({ sourceId: event.target.value })}>
        <option value="">Choose source…</option>
        {candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      {onPick && <button type="button" className="w-fit rounded border border-slate-600 px-2 py-1"
        onClick={() => onPick(layer.id, particle)}>Pick source in Canvas</button>}
      {particle && <p className="text-slate-400">The emitter must have an applied particle playback bake.</p>}
      <div className="grid grid-cols-2 gap-2">
        {number('sizePx', 'Size (px)', .1, 2048)}
        {number('strength', 'Strength', 0, 1, .05)}
        {recipe.rule === 'distance' && number('spacingPx', 'Spacing (px)', .25, 2048)}
        {recipe.rule !== 'follow' && number('dryHalfLifeMs', 'Dry half-life (ms)', 0, 120_000, 50)}
      </div>
      <label className="flex items-center justify-between gap-2">Effect color<input aria-label="Surface mask effect color" type="color" value={look.color}
        onChange={event => setLook({ ...look, color: event.target.value })} /></label>
      <label>Effect texture<select aria-label="Surface mask effect texture" className={control} value={look.textureAssetId ?? ''}
        onChange={event => setLook({ ...look, textureAssetId: event.target.value || undefined })}>
        <option value="">Use effect color</option>
        {scene.assets.filter(asset => asset.type === 'image').map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select></label>
      <details>
        <summary className="cursor-pointer py-1">Advanced</summary>
        <div className="mt-1 grid grid-cols-2 gap-2">
          {number('aspect', 'Brush aspect', .05, 4, .05)}
          {number('angleDeg', 'Brush angle (°)', -3600, 3600)}
          {number('offsetX', 'Brush offset X (px)', -2048, 2048)}
          {number('offsetY', 'Brush offset Y (px)', -2048, 2048)}
          {number('startMs', 'Start (ms)', 0, scene.composition.durationMs)}
          {number('endMs', 'End (ms)', 0, scene.composition.durationMs)}
          <label>Mask resolution<select className={control} value={recipe.resolution}
            onChange={event => patch({ resolution: Number(event.target.value) as SurfaceMaskRecipe['resolution'] })}>
            {[128, 256, 512].map(size => <option key={size} value={size}>{size} × {size}</option>)}
          </select></label>
        </div>
      </details>
    </fieldset>
    {preview && <SurfaceMaskPreview clip={preview} timeMs={timeMs} />}
    {job && <p role="status" className="text-slate-300">{job.error ?? job.progress.message}</p>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="rounded border border-blue-500 px-2 py-1.5 disabled:opacity-40" disabled={disabled || active || !candidates.some(item => item.id === recipe.sourceId)}
        onClick={() => { try { controller.start({ layerId: layer.id, recipe }, look); setPreparedLook(look); setError('') }
          catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) } }}>Prepare Mask Preview</button>
      {(job?.status === 'running' || job?.status === 'queued') &&
        <button type="button" className="rounded border border-slate-600 px-2 py-1.5" onClick={() => controller.cancel()}>Cancel</button>}
      {preview && <>
        <button type="button" className="rounded border border-slate-600 px-2 py-1.5" onClick={() => controller.discard()}>Discard</button>
        <button type="button" className="rounded bg-blue-700 px-2 py-1.5 disabled:opacity-40" disabled={disabled || !matchesPreview || !lookMatches}
          onClick={() => { void controller.apply().catch(cause => setError(cause instanceof Error ? cause.message : String(cause))) }}>Apply Mask Bake</button>
      </>}
    </div>
  </section>
}
