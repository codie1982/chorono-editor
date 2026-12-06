'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { desktopRender, type DesktopRenderer, type RenderScope } from '@/components/desktop/desktopRender'
import type { ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { defaultModelEnvironment, type ModelEnvironment } from '@/lib/model3d/renderSettings/modelEnvironment'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

/** One job's source leases, held until its last frame is uploaded or preparation ends. */
export interface ModelRenderCapture {
  capture(timeMs: number, width: number, height: number): Promise<Uint8Array>
  release(): void
}

export interface ModelRenderProductionSource {
  scope: RenderScope
  revision: number
  durationMs: number
  timeMs: number
  prepareCapture(startMs: number, fps: number, frameCount: number, signal: AbortSignal): Promise<ModelRenderCapture>
  onReview(id: string): void
  startRequest?: { consume(): void }
}

export type RenderInspectorView = 'image' | 'realtime'

export const renderEngineLabels: Record<DesktopRenderer, string> = {
  'cpu-embree': 'CPU · Embree',
  'gpu-webgl2': 'GPU · WebGL2',
  'gpu-webgpu-clustered': 'GPU · Clustered WebGPU',
  'gpu-webgpu-chorono': 'GPU · Chorono Geometry',
}

/** Capture the current draft for the native queue. The inspector owns preparation
 * and scene settings. Switching inspector views leaves capture running. */
export function ModelRenderProduction({ source, settings, environment, onEnvironment, disabled, blocker, view, cameraSettings, children }: {
  source: ModelRenderProductionSource
  settings: ModelRenderSettings
  environment?: ModelEnvironment
  onEnvironment(next: ModelEnvironment): void
  disabled?: boolean
  blocker: string
  view: RenderInspectorView
  cameraSettings: ReactNode
  children: ReactNode
}) {
  const env = environment ?? defaultModelEnvironment()
  const [renderer, setRenderer] = useState<DesktopRenderer>('gpu-webgl2')
  const [animation, setAnimation] = useState(false)
  const [requestedTime, setRequestedTime] = useState<number>()
  const [fps, setFps] = useState(30)
  const [rangeEnd, setRangeEnd] = useState<number>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [hdrError, setHdrError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pickingHdr, setPickingHdr] = useState(false)
  const operation = useRef<AbortController | undefined>()
  const acceptedRequest = useRef<ModelRenderProductionSource['startRequest']>()
  useEffect(() => () => operation.current?.abort(), [])
  const clustered = settings.shader === 'pbr' && settings.antiAliasing === 'standard'
  const selectedRenderer = settings.device === 'cpu' ? 'cpu-embree' : clustered ? renderer : 'gpu-webgl2'
  const sequence = animation && source.durationMs > 0
  // A partial applied cache can begin after zero. Preserve the prior
  // defaults until the user explicitly chooses an output time.
  const defaultTime = sequence ? 0 : source.timeMs
  const startMs = requestedTime === undefined ? defaultTime : Math.min(requestedTime, source.durationMs)
  const maxFrames = Math.max(1, Math.min(1800, Math.ceil((source.durationMs - startMs) * fps / 1000)))
  const count = sequence ? Math.min(rangeEnd ?? maxFrames, maxFrames) : 1
  const set = (patch: Partial<ModelEnvironment>) => onEnvironment({ ...env, ...patch })

  /** Upload poses individually, then hand the immutable job to the queue. */
  const produce = async () => {
    if (operation.current || disabled || blocker) return
    const api = desktopRender()!
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    setError('')
    setStatus('Preparing render…')
    let id: string | undefined
    let capture: ModelRenderCapture | undefined
    try {
      capture = await source.prepareCapture(startMs, fps, count, controller.signal)
      controller.signal.throwIfAborted()
      id = await api.begin(...source.scope, { settings, renderer: selectedRenderer, fps, frameCount: count,
        revision: source.revision, startMs, environment: environment ?? null })
      for (let index = 0; index < count; index++) {
        controller.signal.throwIfAborted()
        setStatus(`Preparing frame ${index + 1} of ${count}…`)
        const bytes = await capture.capture(startMs + index * 1000 / fps, settings.width, settings.height)
        controller.signal.throwIfAborted()
        await api.put(...source.scope, id, index, bytes)
      }
      controller.signal.throwIfAborted()
      await api.submit(...source.scope, id)
      source.onReview(id)
      id = undefined
      setStatus('')
    } catch (failure) {
      if (id) await api.cancel(...source.scope, id).catch(() => undefined)
      setStatus(controller.signal.aborted ? 'Preparation cancelled.' : '')
      if (!controller.signal.aborted) setError((failure as Error).message)
    } finally { capture?.release(); operation.current = undefined; setBusy(false) }
  }

  useEffect(() => {
    const request = source.startRequest
    if (!request || view !== 'image' || acceptedRequest.current === request) return
    acceptedRequest.current = request
    request.consume()
    void produce()
  })

  /** Keep the HDR picker feedback beside the affected settings. */
  const pickHdr = async () => {
    setPickingHdr(true)
    setHdrError('')
    try {
      const hdr = await desktopRender()!.pickHdr(...source.scope)
      if (hdr) set({ hdrHash: hdr.hash, hdrName: hdr.name })
    } catch (failure) { setHdrError((failure as Error).message) }
    finally { setPickingHdr(false) }
  }

  if (view === 'realtime') return null
  const notice = error
    ? <p role="alert" className={`${styles.notice} ${styles.warning}`}>{error}</p>
    : <p role="status" className={styles.hint}>{status || blocker}</p>

  return <>
    <fieldset className={styles.scroll} disabled={disabled || busy || pickingHdr}>
      {cameraSettings}
      <section className={styles.group} aria-label="Render range">
        <h3 className={styles.groupTitle}>Range</h3>
        <div className={styles.fields}>
          <label className={styles.field}>Source range
            <select value={sequence ? 'animation' : 'frame'} onChange={event => { setAnimation(event.target.value === 'animation'); setRequestedTime(undefined) }}>
              <option value="frame">Current frame</option><option value="animation" disabled={source.durationMs <= 0}>Animation</option>
            </select>
          </label>
          {source.durationMs > 0 && <ModelNumber layout="column" label={sequence ? 'First frame time (ms)' : 'Render time (ms)'}
            value={startMs} min={0} max={source.durationMs} step={1}
            resetValue={Math.min(defaultTime, source.durationMs)} onChange={setRequestedTime} />}
          {sequence && <div className={styles.pair}>
            <ModelNumber layout="column" label="Frames per second" value={fps} min={1} max={120} step={1} onChange={next => { setFps(next); setRangeEnd(undefined) }} />
            <ModelNumber layout="column" label="Frame count" value={count} min={1} max={maxFrames} step={1} onChange={next => setRangeEnd(Math.round(next))} />
          </div>}
        </div>
      </section>
      {children}
      {settings.device === 'gpu' && <details className={styles.group}>
        <summary>GPU backend <small>{renderEngineLabels[selectedRenderer].replace('GPU · ', '')}</small></summary>
        <div className={styles.fields}>
          <label className={styles.field}>GPU renderer
            <select value={selectedRenderer} onChange={event => setRenderer(event.target.value as DesktopRenderer)}>
              <option value="gpu-webgl2">WebGL2</option>
              <option value="gpu-webgpu-clustered" disabled={!clustered}>Clustered WebGPU</option>
              <option value="gpu-webgpu-chorono" disabled={!clustered}>Chorono Geometry (Experimental)</option>
            </select>
          </label>
          {!clustered && <p className={styles.hint}>Clustered backends require PBR with standard anti-aliasing.</p>}
        </div>
      </details>}
      <details className={styles.group}>
        <summary>Environment and HDRI</summary>
        <div className={styles.fields}>
          <p className={styles.hint}>{env.hdrName ?? (env.hdrHash ? 'HDRI attached' : 'No HDRI selected')}</p>
          <div className={styles.actions}>
            <button type="button" className={styles.button} onClick={() => void pickHdr()}>{pickingHdr ? 'Opening…' : 'Choose HDRI…'}</button>
            {env.hdrHash && <button type="button" className={styles.button} onClick={() => set({ hdrHash: null, hdrName: undefined })}>Remove</button>}
          </div>
          {hdrError && <p role="alert" className={styles.warning}>{hdrError}</p>}
          {env.hdrHash && <>
            <ModelNumber label="HDRI rotation (°)" value={env.rotationDegrees} min={0} max={360} step={1} onChange={rotationDegrees => set({ rotationDegrees })} />
            <ModelNumber label="HDRI strength" value={env.strength} min={0} max={10} onChange={strength => set({ strength })} />
            <label className={styles.check}><input type="checkbox" checked={env.visible}
              onChange={event => set({ visible: event.target.checked })} /> Show HDRI background in GPU render</label>
          </>}
          <label className={styles.split}>Sky color
            <input type="color" value={`#${env.skyColor.map(value => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`}
              onChange={event => {
                const color = parseInt(event.target.value.slice(1), 16)
                set({ skyColor: [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255] })
              }} />
          </label>
          <ModelNumber label="Sky strength" value={env.skyStrength} min={0} max={10} onChange={skyStrength => set({ skyStrength })} />
        </div>
      </details>
    </fieldset>
    <div className={styles.footer}>
      {(status || error || blocker) && notice}
      <button type="button" className={styles.primary} onClick={() => void produce()} disabled={disabled || !!blocker || busy || pickingHdr}>
        <WelcomeIcon name="play" size={14} />{busy ? 'Preparing…' : count === 1 ? 'Render frame' : `Render ${count} frames`}
      </button>
      {busy && <button type="button" className={styles.button} onClick={() => operation.current?.abort()}>Cancel preparation</button>}
    </div>
  </>
}
