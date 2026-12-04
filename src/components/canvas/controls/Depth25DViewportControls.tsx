'use client'
import { useEffect, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import { getLayerValue, type OverrideMap } from '@/lib/evaluator'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeConfigureDepth25DCmd, type ConfigureDepth25D } from '@/lib/editor/depth25d/Depth25DActions'
import type { Depth25DView } from '@/lib/depth25d/authoringView'
import { Depth25DSettingsPopover } from './Depth25DSettingsPopover'
import ScrubInput from '@/components/inputs/ScrubInput'
import { DEFAULT_LAYER_Z_RANGE, DEPTH25D_LIMIT } from '@/lib/depth25d/validation'
import type { Depth25DLayerZRange } from '@/lib/depth25d/types'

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

/** Separate transient inspection from the saved output camera. Spatial edits
 * use native commands and are disabled in flat view; pan/zoom stay editor-only. */
export function Depth25DViewportControls({ scene, overrides, timeMs, timelineId, selectedLayerId, getScene, dispatch, view, setView, disabled = false }: {
  view: Depth25DView; setView: (view: Depth25DView) => void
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
    if (key && !timelineId) { setError('Select a Timeline before setting a spatial key.'); return }
    execute({ ...options, ...(key ? { timelineId, timeMs } : {}) })
  }
  return <div className="relative flex items-center gap-2" onPointerDown={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
    <label className="sr-only" htmlFor="viewport-depth-projection">Viewport projection</label>
    <select id="viewport-depth-projection" aria-label="Viewport projection" className={control} disabled={disabled} value={view}
      onChange={event => setView(event.target.value as Depth25DView)}>
      <option value="flat2d">2D · Flat view</option><option value="perspective">2.5D · Perspective</option>
    </select>
    {view === 'perspective' && <Depth25DSettingsPopover className={control}>
      <fieldset disabled={disabled} className="min-w-0 space-y-3">
        <legend className="sr-only">2.5D viewport settings</legend>
        <label className="flex items-center gap-2"><input type="checkbox" aria-label="Perspective output" checked={enabled}
          onChange={e=>execute({enabled:e.target.checked,viewportMode:view})} />Perspective output</label>
        <p className="leading-5 text-slate-300">View changes only the editor. Output uses the saved camera. Positive Z is farther away. Cards retain their 2D artwork.</p>
        {camera ? <>
          <label className="flex flex-col gap-1">2.5D camera<select className={control} value={camera.id} onChange={e => execute({ cameraId: e.target.value })}>
            {scene.layers.filter(layer => layer.camera25d).map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
          </select></label>
          <DepthNumber key={camera.id} label="Camera Z (px)" value={getLayerValue(overrides, camera.id, 'depth25d.z', camera.depth25d?.z ?? -1000)}
            apply={value => zEdit({ cameraZ: value }, false)} setKey={value => zEdit({ cameraZ: value }, true)} />
          <DepthNumber label="Focal distance (px)" value={camera.camera25d!.focalLength} min={1} apply={value => execute({ focalLength: value })} />
          <DepthNumber label="Near clip (px)" value={camera.camera25d!.near} min={1} apply={value => execute({ near: value })} />
          {(['cameraX','cameraY','cameraRotationXDeg','cameraRotationYDeg','cameraRotationZDeg'] as const).map((field,i)=>{
            const path=(['positionX','positionY','rotationXDeg','rotationYDeg','rotationZDeg'] as const)[i]
            const label=['Camera X (px)','Camera Y (px)','Camera X rotation (deg)','Camera Y rotation (deg)','Camera Z rotation (deg)'][i]
            return <DepthNumber key={field} label={label} value={getLayerValue(overrides,camera.id,'camera25d.'+path,camera.camera25d![path]??0)}
              apply={value=>zEdit({[field]:value},false)} setKey={value=>zEdit({[field]:value},true)} />
          })}
        </> : <p>The viewport uses a preview camera. Enable Perspective output to save a camera with the scene.</p>}
        <LayerZRangeSettings range={scene.composition.depth25d?.layerZRange ?? DEFAULT_LAYER_Z_RANGE} disabled={disabled}
          apply={layerZRange => execute({ layerZRange })} />
        {selected && <>
          {(['tiltXDeg','tiltYDeg'] as const).map(field=><DepthNumber key={field} label={field==='tiltXDeg'?'Layer X tilt (deg)':'Layer Y tilt (deg)'}
            value={getLayerValue(overrides,selected.id,'depth25d.'+field,selected.depth25d?.[field]??0)}
            apply={value=>zEdit({layerId:selected.id,[field]:value},false)} setKey={value=>zEdit({layerId:selected.id,[field]:value},true)} />)}
        </>}
        <p className="leading-5 text-slate-400">Child cards inherit the parent spatial transform. Use Flat view for point, pivot, resize and skin editing. Depth and keys are retained.</p>
        {error && <p role="alert" className="rounded border border-red-700 p-2 text-red-200">{error}</p>}
      </fieldset>
    </Depth25DSettingsPopover>}
  </div>
}

/** Change both authoring limits in one commit. The draft stays local and
 * never moves existing layers or changes their animation. */
function LayerZRangeSettings({ range, disabled, apply }: {
  range: Depth25DLayerZRange; disabled: boolean; apply(range: Depth25DLayerZRange): void
}) {
  const [min, setMin] = useState(range.min), [max, setMax] = useState(range.max)
  useEffect(() => { setMin(range.min); setMax(range.max) }, [range.min, range.max])
  return <div className="space-y-2 border-t border-slate-700 pt-2">
    <div className="font-medium">Layer depth range</div>
    <div className="grid grid-cols-2 gap-2">
      <div>Min Z (px)<ScrubInput fieldLabel="Min Z" value={min} onChange={setMin} disabled={disabled}
        min={-DEPTH25D_LIMIT} max={DEPTH25D_LIMIT} resetValue={DEFAULT_LAYER_Z_RANGE.min} /></div>
      <div>Max Z (px)<ScrubInput fieldLabel="Max Z" value={max} onChange={setMax} disabled={disabled}
        min={-DEPTH25D_LIMIT} max={DEPTH25D_LIMIT} resetValue={DEFAULT_LAYER_Z_RANGE.max} /></div>
    </div>
    {min > max && <p role="status">Min Z must be less than or equal to Max Z.</p>}
    <button type="button" className={control} disabled={disabled || min > max || min === range.min && max === range.max}
      onClick={() => apply({ min, max })}>Apply range</button>
  </div>
}
