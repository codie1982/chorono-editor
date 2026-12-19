'use client'
import { useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { Asset, Layer } from '@/lib/types'
import type { ModelBoxPreview } from '@/lib/model3d/inspection/modelBoxPreview'
import { MODEL_VIEW_LABELS, type ModelViewPreset } from '@/lib/model3d/inspection/viewPresets'
import { activeSceneCamera } from '@/lib/model3d/source/modelSceneObjects'
import type { ModelBoxSize, ModelBoxView } from '@/lib/model3d/source/modelBoxView'
import { isModelBoxLocked, modelBoxMediaSize, selectModelBoxPicture } from '@/lib/model3d/source/modelBoxSizing'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import type { QuickRenderHost } from './quickModelRender'
import { QuickModelRenderPanel } from './QuickModelRenderPanel'

export interface ModelPreviewControls {
  settings: ModelBoxPreview
  inspect(settings: ModelBoxPreview): void
  open(): void
  decodedSize?(asset: Asset): ModelBoxSize | undefined
  commit?(layer: Layer): void
  renderHost?: QuickRenderHost
}

const defaults: ModelBoxPreview = {}

/** Keep the display outside project history and share it between the floating
 * appearance strip, dock and native window. Never reuse a view across documents. */
export function useModelPreview(document: AbortSignal, layerId: string | null) {
  const [current, setCurrent] = useState<{ document: AbortSignal; layerId: string | null; settings: ModelBoxPreview }>()
  return {
    settings: current && current.document === document && current.layerId === layerId ? current.settings : defaults,
    inspect: (settings: ModelBoxPreview) => { if (!document.aborted) setCurrent({ document, layerId, settings }) },
  }
}

interface Props {
  layer: Layer
  assets: readonly Asset[]
  onChange(layer: Layer): void
  controls: ModelPreviewControls
}

const presets = ['perspective', 'front', 'back', 'top', 'bottom', 'left', 'right'] as const satisfies readonly ModelViewPreset[]

/** Both entry points choose the same source by ID. Free orientations and
 * shading are temporary. Leaving an assigned camera or render restores live
 * content without changing the 3D scene's active camera or its legacy pose. */
export function ModelBoxViewControls({ layer, assets, onChange, controls, compact }: Props & { compact?: boolean }) {
  const data = layer.model3d!
  const { settings, inspect } = controls
  const [error, setError] = useState('')
  const cameras = data.sceneObjects?.objects.filter(object => object.kind === 'camera' && object.renderable !== false) ?? []
  const images = assets.filter(asset => asset.type === 'image'), videos = assets.filter(asset => asset.type === 'video')
  const view = data.boxView
  const automatic = activeSceneCamera(data)
  const free = view?.kind === 'box-camera' || !view && !automatic
  const choice = free && settings.preset ? 'view:' + settings.preset
    : view?.kind === 'scene-camera' ? 'camera:' + view.cameraId : view?.kind ?? 'auto'
  const media = view?.kind === 'image' ? images : view?.kind === 'video' ? videos : []
  const apply = (view: ModelBoxView | undefined, preset?: ModelViewPreset) => {
    try {
      const next = selectModelBoxPicture(layer, view, assets, controls.decodedSize)
      if (controls.commit) controls.commit(next)
      else onChange(next)
      inspect({ ...settings, preset })
      setError('')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not switch the 3D preview.')
    }
  }
  const available = (asset: Asset) => {
    try { modelBoxMediaSize(asset, controls.decodedSize?.(asset)); return true } catch { return false }
  }
  const setChoice = (value: string) => {
    const preset = presets.find(name => value === 'view:' + name)
    if (preset) {
      if (!free) apply({ kind: 'box-camera' }, preset)
      else { setError(''); inspect({ ...settings, preset }) }
      return
    }
    if (value === 'auto') apply(undefined)
    else if (value === 'box-camera') apply({ kind: 'box-camera' })
    else if (cameras.some(camera => 'camera:' + camera.id === value))
      apply({ kind: 'scene-camera', cameraId: value.slice(7) })
    else if (value === 'image' || value === 'video') {
      const candidates = value === 'image' ? images : videos
      const asset = candidates.find(available) ?? candidates[0]
      if (asset) apply({ kind: value, assetId: asset.id })
    }
  }
  return <>
    <label className={compact ? 'quick-appearance-field' : 'grid min-w-0 gap-1.5'}><span>Viewport</span>
      <SelectControl className="w-full" value={choice} onChange={event => setChoice(event.target.value)} aria-label="3D box picture source">
        <optgroup label="Free views">
          {presets.map(name => <option key={name} value={'view:' + name}>{MODEL_VIEW_LABELS[name]}</option>)}
          <option value="box-camera">Original box view</option>
        </optgroup>
        <optgroup label="Scene cameras">
          <option value="auto">{automatic ? 'Automatic · ' + automatic.name + ' (free size)' : 'Automatic · Original view'}</option>
          {cameras.map(camera => <option key={camera.id} value={'camera:' + camera.id}>{camera.name}</option>)}
          {view?.kind === 'scene-camera' && !cameras.some(camera => camera.id === view.cameraId) && <option value={choice}>Unavailable camera</option>}
        </optgroup>
        <optgroup label="Project media">
          {view?.kind === 'sequence' && <option value="sequence">Rendered sequence</option>}
          <option value="image" disabled={!images.length}>Rendered image{images.length ? '' : ' · import first'}</option>
          <option value="video" disabled={!videos.length}>Rendered video{videos.length ? '' : ' · import first'}</option>
        </optgroup>
      </SelectControl>
    </label>
    {(view?.kind === 'image' || view?.kind === 'video') && <label className="grid min-w-0 gap-1.5"><span>{view.kind === 'image' ? 'Image asset' : 'Video asset'}</span>
      <SelectControl className="w-full" value={view.assetId} onChange={event => apply({ ...view, assetId: event.target.value })}
        aria-label={'3D box ' + view.kind + ' asset'}>
        {!media.some(asset => asset.id === view.assetId) && <option value={view.assetId}>Unavailable asset</option>}
        {media.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </SelectControl>
    </label>}
    {error && <p role="alert" className="break-words text-xs text-amber-200">{error}</p>}
    {isModelBoxLocked(layer) && <p role="status" className="text-xs tabular-nums text-sky-200">
      Locked · {layer.size?.width} × {layer.size?.height} px
    </p>}
    {view && view.kind !== 'box-camera' && !isModelBoxLocked(layer) && <button type="button" onClick={() => apply(view)}
      className="rounded border border-slate-600 px-2 py-1.5 text-xs hover:bg-slate-700">Match source size</button>}
    {compact && <button type="button" className="flex items-center gap-2 rounded border border-slate-600 px-2 py-1.5 text-xs hover:bg-slate-700 focus-visible:outline-sky-300" onClick={controls.open}>
      <WelcomeIcon name="viewport" size={15} />Open 3D Preview
    </button>}
  </>
}

/** A single scroll owner for the dock and native panel. Only one live,
 * editable model can supply a current picture. Scene commands stay with the host. */
export function ModelPreviewPanel({ layer, assets, onChange, controls, disabled }: Omit<Props, 'layer'> & { layer: Layer | null; disabled?: boolean }) {
  if (!layer?.model3d || layer.type !== 'model3d') return <p className="p-3 text-xs text-slate-300">Select one 3D layer in the 2D composition.</p>
  const data = layer.model3d
  const { settings, inspect } = controls
  const rendered = data.boxView?.kind === 'image' || data.boxView?.kind === 'video' || data.boxView?.kind === 'sequence'
  const locked = layer.hidden || layer.locked || layer.frozen || !!layer.instanceOf
  const render = data.render ?? defaultModelRenderSettings()
  return <section aria-label="3D Preview settings" className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs leading-relaxed text-slate-200">
    <header className="space-y-1">
      <h3 className="flex items-center gap-2 font-semibold"><WelcomeIcon name="box" size={16} /><span className="min-w-0 break-words">{layer.name}</span></h3>
      <p className="break-words text-slate-400">{assets.find(asset => asset.id === data.assetId)?.name ?? 'Source unavailable'}</p>
    </header>
    {locked && <p role="status">Select a visible, unlocked source layer to change its picture.</p>}
    <fieldset className="grid min-w-0 gap-3" disabled={disabled || locked}>
      <ModelBoxViewControls layer={layer} assets={assets} onChange={onChange} controls={controls} />
      {!rendered && <>
        <label className="grid min-w-0 gap-1.5">Display
          <SelectControl value={settings.display ?? 'material'} onChange={e => {
            const display = e.target.value
            if (display === 'material' || display === 'shaded' || display === 'wireframe') inspect({ ...settings, display })
          }}>
            <option value="material">Material Preview</option><option value="shaded">Solid</option><option value="wireframe">Wireframe</option>
          </SelectControl>
        </label>
        <label className="grid min-w-0 gap-1.5">Grid and axes
          <SelectControl value={settings.grid === undefined ? 'auto' : settings.grid ? 'on' : 'off'}
            onChange={e => inspect({ ...settings, grid: e.target.value === 'auto' ? undefined : e.target.value === 'on' })}>
            <option value="auto">Auto · empty scenes</option><option value="on">Show</option><option value="off">Hide</option>
          </SelectControl>
        </label>
      </>}
    </fieldset>
    <p className="text-slate-300">{isModelBoxLocked(layer)
      ? 'Choose a free view to restore the previous box size.'
      : 'Free views, display and grid apply to the selected box while editing. Camera and media choices are saved.'}</p>
    <div className="flex flex-wrap justify-between gap-2 border-t border-slate-700 pt-3">
      <span>Render size</span><span className="tabular-nums">{render.width} × {render.height} px</span>
    </div>
    {controls.renderHost && controls.commit && <QuickModelRenderPanel key={JSON.stringify(controls.renderHost.scope)} layer={layer} host={controls.renderHost}
      commit={controls.commit} disabled={disabled || locked} />}
  </section>
}
