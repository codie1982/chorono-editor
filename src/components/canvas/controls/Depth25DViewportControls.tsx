'use client'
import { useEffect, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import { getLayerValue, type OverrideMap } from '@/lib/evaluator'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeConfigureDepth25DCmd, type ConfigureDepth25D } from '@/lib/editor/depth25d/Depth25DActions'
import { Depth25DSettingsPopover } from './Depth25DSettingsPopover'

const control = 'min-h-9 rounded border border-slate-600 bg-slate-800 px-2 text-xs text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-300 disabled:opacity-40'

/** Local numeric draft; applying/keying is explicit and one Undo. External
 * playhead/source changes refresh the draft, without writing evaluated values. */
function DepthNumber({ label, value, apply, setKey, min = -1000000 }: {
  label: string; value: number; min?: number; apply: (value: number) => void; setKey?: (value: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const valid = draft.trim() !== '' && Number.isFinite(Number(draft)) && Number(draft) >= min && Number(draft) <= 1000000
  return <div className="space-y-1">
    <label className="flex flex-col gap-1">{label}<input aria-label={label} className={control} type="number" min={min} max="1000000" step="10" value={draft}
      onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && valid) apply(Number(draft)) }} /></label>
    <div className="flex gap-2"><button type="button" className={control} disabled={!valid} onClick={() => apply(Number(draft))}>Apply {label}</button>
      {setKey && <button type="button" className={control} disabled={!valid} onClick={() => setKey(Number(draft))}>Key {label}</button>}</div>
  </div>
}

/** Saved projection choice within the existing 2D viewport. Camera controller
 * exposes only Z; zoom/pan and the independent 3D workspace stay owned by their
 * existing tools. All changes use the same guarded native command as MCP. */
export function Depth25DViewportControls({ scene, overrides, timeMs, timelineId, selectedLayerId, getScene, dispatch, disabled = false }: {
  scene: ChronoScene; overrides: OverrideMap; timeMs: number; timelineId?: string; selectedLayerId: string | null
  getScene: () => ChronoScene; dispatch: (command: EditorCommand) => void; disabled?: boolean
}) {
  const [error, setError] = useState('')
  const enabled = scene.composition.depth25d?.enabled ?? false
  const camera = scene.layers.find(layer => layer.id === scene.composition.depth25d?.cameraId && layer.camera25d)
  const selected = scene.layers.find(layer => layer.id === selectedLayerId && !layer.camera25d && layer.type !== 'audio')
  const execute = (options: ConfigureDepth25D) => {
    try { dispatch(makeConfigureDepth25DCmd(getScene(), options)); setError('') }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }
  const zEdit = (options: ConfigureDepth25D, key: boolean) => {
    if (key && !timelineId) { setError('Select a Timeline before setting a Z key.'); return }
    execute({ ...options, ...(key ? { timelineId, timeMs } : {}) })
  }
  return <div className="relative flex items-center gap-2" onPointerDown={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
    <label className="sr-only" htmlFor="viewport-depth-projection">Viewport projection</label>
    <select id="viewport-depth-projection" aria-label="Viewport projection" className={control} disabled={disabled} value={enabled ? '2.5d' : '2d'}
      onChange={e => execute({ enabled: e.target.value === '2.5d' })}>
      <option value="2d">2D</option><option value="2.5d">2.5D · Z camera</option>
    </select>
    <Depth25DSettingsPopover className={control}>
      <fieldset disabled={disabled} className="min-w-0 space-y-3">
        <legend className="sr-only">2.5D viewport settings</legend>
        <p className="leading-5 text-slate-300">Camera looks toward +Z at the canvas center. Positive layer Z is farther away. Zoom and pan remain viewport tools.</p>
        {camera ? <>
          <label className="flex flex-col gap-1">2.5D camera<select className={control} value={camera.id} onChange={e => execute({ cameraId: e.target.value })}>
            {scene.layers.filter(layer => layer.camera25d).map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
          </select></label>
          <DepthNumber key={camera.id} label="Camera Z (px)" value={getLayerValue(overrides, camera.id, 'depth25d.z', camera.depth25d?.z ?? -1000)}
            apply={value => zEdit({ cameraZ: value }, false)} setKey={value => zEdit({ cameraZ: value }, true)} />
          <DepthNumber label="Focal distance (px)" value={camera.camera25d!.focalLength} min={1} apply={value => execute({ focalLength: value })} />
          <DepthNumber label="Near clip (px)" value={camera.camera25d!.near} min={1} apply={value => execute({ near: value })} />
        </> : <p>Select 2.5D to create a Z camera controller.</p>}
        {selected && <DepthNumber key={selected.id} label="Layer Z (px)" value={getLayerValue(overrides, selected.id, 'depth25d.z', selected.depth25d?.z ?? 0)}
          apply={value => zEdit({ layerId: selected.id, z: value }, false)} setKey={value => zEdit({ layerId: selected.id, z: value }, true)} />}
        <p className="leading-5 text-slate-400">Depth adds to parent depth. Groups keep their compositing scope. Returning to 2D retains depth and keys.</p>
        {error && <p role="alert" className="rounded border border-red-700 p-2 text-red-200">{error}</p>}
      </fieldset>
    </Depth25DSettingsPopover>
    {error && <span role="status" className="max-w-48 text-xs text-red-200" title={error}>Open Depth: {error}</span>}
  </div>
}
