'use client'

import { useEffect, useRef, useState } from 'react'
import { desktopRender, type DesktopRenderer, type RenderScope } from '@/components/desktop/desktopRender'
import type { ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { defaultModelEnvironment, type ModelEnvironment } from '@/lib/model3d/renderSettings/modelEnvironment'
import { ModelNumber } from './ModelNumber'
import { useRenderOutputs } from './useRenderOutputs'

export interface ModelRenderProductionSource {
  scope: RenderScope
  revision: number
  durationMs: number
  timeMs: number
  capture(timeMs: number, width: number, height: number): Promise<Uint8Array>
  onExport(): void
}

const button = 'rounded border border-slate-600 px-2 py-1 enabled:hover:bg-slate-700 disabled:opacity-50'
const card = 'space-y-2 rounded-lg border border-slate-700 bg-[#101a2a] p-3'

/** Produce retained render frames from a frozen detail draft. Delivery format
 * selection is handled by the Export workspace after the native job completes. */
export function ModelRenderProduction({ source, settings, environment, onEnvironment, disabled }: {
  source: ModelRenderProductionSource
  settings: ModelRenderSettings
  environment?: ModelEnvironment
  onEnvironment(next: ModelEnvironment): void
  disabled: boolean
}) {
  const env = environment ?? defaultModelEnvironment()
  const [renderer, setRenderer] = useState<DesktopRenderer>('gpu-webgl2')
  const [animation, setAnimation] = useState(false)
  const [fps, setFps] = useState(30)
  const [rangeEnd, setRangeEnd] = useState<number>()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const operation = useRef<AbortController | undefined>()
  const { jobs, error } = useRenderOutputs(source.scope)
  useEffect(() => () => operation.current?.abort(), [])
  const selectedRenderer = settings.device === 'cpu' ? 'cpu-embree'
    : settings.shader === 'toon' || settings.antiAliasing === 'high' ? 'gpu-webgl2' : renderer
  const count = animation && source.durationMs > 0 ? Math.min(1800, rangeEnd ?? Math.ceil(source.durationMs * fps / 1000)) : 1
  const set = (patch: Partial<ModelEnvironment>) => onEnvironment({ ...env, ...patch })

  /** Stage one pose at a time so a long timeline does not require a batch of
   * GLB buffers in the renderer. Leaving before submission cleans the stage. */
  const produce = async () => {
    const api = desktopRender()!
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    let id: string | undefined
    const startMs = animation && source.durationMs > 0 ? 0 : source.timeMs
    try {
      id = await api.begin(...source.scope, { settings, renderer: selectedRenderer, fps, frameCount: count,
        revision: source.revision, startMs, environment: environment ?? null })
      for (let index = 0; index < count; index++) {
        controller.signal.throwIfAborted()
        setStatus(`Preparing frame ${index + 1} of ${count}…`)
        const bytes = await source.capture(startMs + index * 1000 / fps, settings.width, settings.height)
        controller.signal.throwIfAborted()
        await api.put(...source.scope, id, index, bytes)
      }
      controller.signal.throwIfAborted()
      await api.submit(...source.scope, id)
      id = undefined
      setStatus('Render queued.')
    } catch (error) {
      if (id) await api.cancel(...source.scope, id).catch(() => undefined)
      setStatus(controller.signal.aborted ? 'Preparation cancelled.' : (error as Error).message)
    } finally { operation.current = undefined; setBusy(false) }
  }

  const pickHdr = async () => {
    try {
      const hdr = await desktopRender()!.pickHdr(...source.scope)
      if (hdr) set({ hdrHash: hdr.hash, hdrName: hdr.name })
    } catch (error) { setStatus((error as Error).message) }
  }

  return <>
    <details open className={card}><summary>Environment and HDRI</summary>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} disabled={disabled || busy} onClick={() => void pickHdr()}>Choose HDRI…</button>
        {env.hdrHash && <button type="button" className={button} disabled={disabled || busy}
          onClick={() => set({ hdrHash: null, hdrName: undefined })}>Remove HDRI</button>}
      </div>
      <p className="break-all text-slate-400">{env.hdrName ?? 'No HDRI selected'}</p>
      <ModelNumber label="HDRI rotation (°)" value={env.rotationDegrees} min={0} max={360} step={1} onChange={rotationDegrees => set({ rotationDegrees })} />
      <ModelNumber label="HDRI strength" value={env.strength} min={0} max={10} onChange={strength => set({ strength })} />
      <ModelNumber label="Sky strength" value={env.skyStrength} min={0} max={10} onChange={skyStrength => set({ skyStrength })} />
      <label className="flex items-center gap-2">Sky color <input type="color" value={`#${env.skyColor.map(value => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`}
        onChange={event => {
          const color = parseInt(event.target.value.slice(1), 16)
          set({ skyColor: [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255] })
        }} /></label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={env.visible} disabled={!env.hdrHash}
        onChange={event => set({ visible: event.target.checked })} /> Show HDRI background in GPU render</label>
    </details>
    <section className={card} aria-label="Render frames">
      {settings.device === 'gpu' && <label className="flex flex-wrap items-center justify-between gap-2">GPU renderer
        <select className={button} value={selectedRenderer} onChange={event => setRenderer(event.target.value as DesktopRenderer)}>
          <option value="gpu-webgl2">WebGL2</option>
          <option value="gpu-webgpu-clustered" disabled={settings.shader !== 'pbr' || settings.antiAliasing !== 'standard'}>Clustered WebGPU</option>
          <option value="gpu-webgpu-chorono" disabled={settings.shader !== 'pbr' || settings.antiAliasing !== 'standard'}>Chorono Geometry (Experimental)</option>
        </select></label>}
      <label className="flex items-center justify-between gap-2">Source range<select className={button}
        value={animation && source.durationMs > 0 ? 'animation' : 'frame'} onChange={event => setAnimation(event.target.value === 'animation')}>
        <option value="frame">Current frame</option><option value="animation" disabled={source.durationMs <= 0}>Animation</option>
      </select></label>
      {animation && source.durationMs > 0 && <>
        <ModelNumber label="Frames per second" value={fps} min={1} max={120} step={1} onChange={next => { setFps(next); setRangeEnd(undefined) }} />
        <ModelNumber label="Frame count" value={count} min={1} max={Math.min(1800, Math.ceil(source.durationMs * fps / 1000))} step={1} onChange={setRangeEnd} />
      </>}
      <button type="button" className="desktop-primary w-full rounded px-3 py-2 disabled:opacity-50" onClick={() => void produce()} disabled={disabled || busy}>
        {busy ? 'Preparing…' : count === 1 ? 'Render frame' : `Render ${count} frames`}
      </button>
      {busy && <button type="button" className={button} onClick={() => operation.current?.abort()}>Cancel preparation</button>}
      {(status || error) && <p role="status">{status || error}</p>}
    </section>
    <section aria-label="Render queue" className={card}>
      <h3 className="font-medium">Render queue</h3>
      {jobs.length === 0 && <p className="text-slate-400">No render jobs yet.</p>}
      {jobs.slice(0, 8).map(job => <div key={job.id} className="space-y-2 border-t border-slate-700 pt-2">
        <p>{job.state} · {job.completed}/{job.frameCount} · {job.settings.width} × {job.settings.height}</p>
        {job.error && <p role="status" className="break-words text-amber-200">{job.error}</p>}
        {job.warnings.length > 0 && <details><summary>Render warnings</summary><ul>{job.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul></details>}
        {['queued', 'rendering'].includes(job.state) && <button type="button" className={button}
          onClick={() => void desktopRender()!.cancel(...source.scope, job.id).catch(error => setStatus(error.message))}>Cancel job</button>}
        {['failed', 'cancelled', 'interrupted'].includes(job.state) && <button type="button" className={button}
          onClick={() => void desktopRender()!.retry(...source.scope, job.id).catch(error => setStatus(error.message))}>Resume job</button>}
      </div>)}
      {jobs.some(job => job.state === 'completed') && <button type="button" className={button} onClick={source.onExport}>Open Export</button>}
    </section>
  </>
}
