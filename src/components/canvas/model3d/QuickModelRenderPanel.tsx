'use client'

import { useEffect, useRef, useState } from 'react'
import { desktopRender } from '@/components/desktop/desktopRender'
import { useLiveRenderFrame } from '@/components/detail/model3d/useLiveRenderFrame'
import { useRenderOutputs } from '@/components/detail/model3d/useRenderOutputs'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { isModelBoxLocked, selectModelBoxPicture } from '@/lib/model3d/source/modelBoxSizing'
import { msToFrame } from '@/lib/timeline/coordinates'
import type { Layer } from '@/lib/types'
import { ModelRenderLayers } from '@/components/detail/model3d/ModelRenderLayers'
import type { RenderPass } from '@/lib/model3d/render/renderPasses'
import { lastQuickRenderFrame, submitQuickRender, type QuickRenderHost, type QuickRenderOptions } from './quickModelRender'
import { ModelBoxOutputs } from './ModelBoxOutputs'

interface Props {
  layer: Layer
  host: QuickRenderHost
  commit(layer: Layer): void
  disabled?: boolean
}

const button = 'min-h-8 rounded border border-slate-600 px-2 py-1.5 text-xs hover:bg-slate-700 disabled:opacity-50 focus-visible:outline-sky-300'
const primary = 'min-h-8 rounded bg-blue-600 px-2 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 focus-visible:outline-sky-300'

/** Capture one committed frame. A free viewport requires an explicit camera
 * choice before a job can start. Only pending uploads are owned by this panel.
 * Progress and cancellation for submitted frames use the shared native queue. */
export function QuickModelRenderPanel({ host, layer, commit, disabled }: Props) {
  const api = desktopRender()
  const source = host.getScene()
  const fps = source.composition.frameRate
  const last = lastQuickRenderFrame(source)
  const current = Math.max(0, Math.min(msToFrame(host.timeMs, fps), last))
  const [frame, setFrame] = useState<number>()
  const [passes, setPasses] = useState<RenderPass[]>(['beauty'])
  const [quality, setQuality] = useState<QuickRenderOptions['quality']>('standard')
  const [background, setBackground] = useState<QuickRenderOptions['background']>('transparent')
  const [choose, setChoose] = useState(false)
  const [candidate, setCandidate] = useState('')
  const [id, setId] = useState<string>()
  const [error, setError] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [cancelled, setCancelled] = useState(false)
  const operation = useRef<AbortController>()
  const { jobs, error: queueError } = useRenderOutputs(api ? host.scope : undefined, !!api)
  const job = jobs.find(job => job.id === id)
  const running = !!id && (!job || ['preparing', 'queued', 'rendering'].includes(job.state))
  const live = useLiveRenderFrame(host.scope, job?.state === 'rendering' && job.raw !== true && job.settings.device === 'cpu' ? id : undefined)
  const cameras = layer.model3d?.sceneObjects?.objects.filter(camera => camera.kind === 'camera' && camera.renderable !== false) ?? []
  const view = layer.model3d?.boxView
  const assigned = view?.kind === 'scene-camera' && isModelBoxLocked(layer) && cameras.some(camera => camera.id === view.cameraId)
  const size = layer.model3d?.render ?? defaultModelRenderSettings()
  const incompatible = background !== 'transparent' && passes.length > 1
  const needsCamera = choose && !assigned
  const [project, sceneId] = host.scope
  useEffect(() => {
    setId(undefined)
    setError('')
    setChoose(false)
    setPreparing(false)
    setCancelled(false)
    return () => { operation.current?.abort(); operation.current = undefined }
  }, [host.document, project, sceneId])

  /** The host commits the camera and resolution synchronously. Capture then
   * reads the updated committed scene and never the previous render closure. */
  const start = async () => {
    if (!api || operation.current || running || disabled || host.document.aborted) return
    if (!assigned && !choose) { setChoose(true); setCandidate(''); return }
    const controller = new AbortController()
    operation.current = controller
    setError('')
    setCancelled(false)
    try {
      if (!assigned) {
        if (!cameras.some(camera => camera.id === candidate)) throw new Error('Choose an available camera first.')
        commit(selectModelBoxPicture(layer, { kind: 'scene-camera', cameraId: candidate }, source.assets))
      }
      setChoose(false)
      setId(undefined)
      setPreparing(true)
      const jobId = await submitQuickRender(host, { frame: frame ?? current, quality, background, passes }, api, controller.signal)
      if (operation.current === controller) setId(jobId)
    } catch (error) {
      if (operation.current === controller && !controller.signal.aborted)
        setError(error instanceof Error ? error.message : 'Quick Render failed.')
    } finally {
      if (operation.current === controller) { operation.current = undefined; setPreparing(false) }
    }
  }

  /** Abort capture locally or cancel a submitted native job by its scoped ID. */
  const cancel = async () => {
    if (operation.current) { operation.current.abort(); setCancelled(true); return }
    if (!api || !id || !running) return
    try { await api.cancel(...host.scope, id) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Cancellation failed.') }
  }

  return <section className="grid min-w-0 gap-2 border-t border-slate-700 pt-3" aria-label="Quick Render">
    <h4 className="font-semibold">Quick Render</h4>
    {!cameras.length ? <>
      <p>To render a frame, add or enable a camera in the 3D scene.</p>
      <button type="button" className={button} disabled={disabled} onClick={host.openEditor}>Open 3D editor</button>
    </> : !api ? <p>Open the desktop editor to render a frame.</p> :
      <fieldset className="grid min-w-0 gap-2" disabled={disabled || preparing || running}>
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <div className="grid min-w-0 gap-1">
            <span>Frame · {fps} fps</span>
            <ScrubInput fieldLabel="Render frame" min={0} max={last} step={1} integer resetValue={current}
              value={frame ?? current} onChange={value => setFrame(Math.round(value))} />
          </div>
          <label className="grid min-w-0 gap-1">Quality
            <SelectControl aria-label="Render quality" value={quality} onChange={event => {
              if (event.target.value === 'draft' || event.target.value === 'standard' || event.target.value === 'high') setQuality(event.target.value)
            }}>
              {background === 'transparent' && <option value="draft">Draft · 4</option>}
              <option value="standard">{background === 'transparent' ? 'Standard · 32' : 'Standard AA'}</option>
              <option value="high">{background === 'transparent' ? 'High · 64' : 'High AA'}</option>
            </SelectControl>
          </label>
        </div>
        {frame !== undefined && <button type="button" className={button} onClick={() => setFrame(undefined)}>Use playhead · {current}</button>}
        <label className="grid min-w-0 gap-1">Background
          <SelectControl aria-label="Render background" value={background} onChange={event => {
            const value = event.target.value
            if (value === 'opaque' || value === 'transparent' || value === 'hdri') {
              setBackground(value)
              if (value !== 'transparent' && quality === 'draft') setQuality('standard')
            }
          }}>
            <option value="transparent">Transparent · CPU</option>
            <option value="opaque">Opaque · GPU</option>
            <option disabled={!layer.model3d?.renderEnvironment?.hdrHash} value="hdri">HDRI · GPU</option>
          </SelectControl>
        </label>
        <ModelRenderLayers passes={passes} onChange={setPasses} cpu={background === 'transparent'}
          pixels={size.width * size.height} />
        {needsCamera && <>
          <label className="grid min-w-0 gap-1">Select a camera to lock the box size
            <SelectControl aria-label="Quick Render camera" value={candidate} onChange={e => setCandidate(e.target.value)}>
              <option value="">Choose a camera…</option>
              {cameras.map(camera => <option key={camera.id} value={camera.id}>{camera.name}</option>)}
            </SelectControl>
          </label>
          <button type="button" className={button} onClick={() => { setChoose(false); setError('') }}>Cancel</button>
        </>}
        <button type="button" className={primary} disabled={incompatible || needsCamera && !candidate} onClick={() => void start()}>
          {needsCamera ? 'Lock and render' : 'Quick Render'}
        </button>
      </fieldset>}
    {(preparing || running) && <>
      <progress className="w-full accent-sky-400" aria-label="Quick Render progress" max={live?.totalTiles || 1} value={live?.completedTiles} />
      <button type="button" className={button} onClick={() => void cancel()}>Cancel render</button>
    </>}
    <div role="status" className="break-words text-slate-300">
      {cancelled ? 'Preparation cancelled.' : preparing ? 'Preparing frame…' : id && !job ? 'Waiting for the queue…' : job && <>
        {job.cameraName} · {job.state}{live && ` · ${live.completedTiles}/${live.totalTiles} tiles`}
      </>}
    </div>
    {(error || job?.error || queueError) && <p role="alert" className="break-words text-amber-200">{error || job?.error || queueError}</p>}
    {host.apply && <ModelBoxOutputs host={host} layer={layer} jobs={jobs} submitted={id}
      disabled={disabled || preparing} commit={commit} />}
  </section>
}
