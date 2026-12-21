'use client'

import { editorAnalytics } from '@/lib/editor/analytics'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { desktopRender, type DesktopRenderer, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'
import type { ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import type { ModelRenderTarget } from '@/lib/model3d/render/modelRenderTarget'
import { defaultModelEnvironment, type ModelEnvironment } from '@/lib/model3d/renderSettings/modelEnvironment'
import { planModelRenderSequence, type ModelRenderShot } from '@/lib/model3d/render/modelRenderSequence'
import { defaultFocus } from './ModelFocusSettings'
import { ModelRenderLayers } from './ModelRenderLayers'
import { estimatedFrameBytes, MAX_OUTPUT_BYTES, supportsTransparentToon, deliveredPasses, supportedPasses, type RenderPass } from '@/lib/model3d/render/renderPasses'
import { ModelRenderShots, type RenderCameraOption } from './ModelRenderShots'
import { ModelRenderSequencePreview, type RenderSequenceSample } from './ModelRenderSequencePreview'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

/** One job's source leases, held until its last frame is uploaded or preparation ends. */
export interface ModelRenderCapture {
  modelSourceHash?: string
  capture(timeMs: number, width: number, height: number, cameraId?: string): Promise<Uint8Array>
  release(): void
}

export interface ModelRenderProductionSource {
  scope: RenderScope
  revision: number
  durationMs: number
  name: string
  timeMs: number
  prepareCapture(startMs: number, fps: number, frameCount: number, signal: AbortSignal, target?: ModelRenderTarget): Promise<ModelRenderCapture>
  cameraId?: string
  selectedModel?: Omit<ModelRenderTarget, 'mode'>
  recall?: { job: DesktopRenderJob; note?: string }
  onChooseModel(): void
  onReview(id: string): void
  previewVisible: boolean
  boxShots?:import('@/lib/model3d/animation/boxShots').BoxShots
  onBoxShots?(sequence?:import('@/lib/model3d/animation/boxShots').BoxShots):void
  onSequencePreview(sample?: RenderSequenceSample): void
  startRequest?: { consume(): void }
}

export const renderEngineLabels: Record<DesktopRenderer, string> = {
  'cpu-embree': 'CPU · Embree',
  'gpu-webgl2': 'GPU · WebGL2',
  'gpu-webgpu-clustered': 'GPU · Clustered WebGPU',
  'gpu-webgpu-chorono': 'GPU · Chorono Geometry',
}

/** Capture the current draft for the native queue with the selected output renderer. */
export function ModelRenderProduction({ source, settings, environment, onEnvironment, onBackground, disabled, blocker, cameraBlocker, cameras, renderer, engineSettings, cameraSettings, children }: {
  source: ModelRenderProductionSource
  settings: ModelRenderSettings
  environment?: ModelEnvironment
  onEnvironment(next: ModelEnvironment): void
  onBackground(value: 'transparent' | 'opaque' | 'hdri'): void
  disabled?: boolean
  blocker: string
  cameraBlocker: string
  cameras: readonly RenderCameraOption[]
  renderer: DesktopRenderer
  engineSettings: ReactNode
  cameraSettings: ReactNode
  children: ReactNode
}) {
  const env = environment ?? defaultModelEnvironment()
  const [folderKey, sceneId] = source.scope
  const [capacity, setCapacity] = useState<{maxOutputBytes: number; pressure: string; transport?: {version:2;oidn:boolean} | null}>()
  useEffect(() => {
    let active = true
    const update = async () => {
      try {
        const next = await desktopRender()?.capacity?.(folderKey, sceneId)
        if (active) setCapacity(next)
      } catch { if (active) setCapacity(undefined) }
    }
    setCapacity(undefined)
    void update()
    const timer = setInterval(update, 10000)
    return () => { active = false; clearInterval(timer) }
  }, [folderKey, sceneId])
  const [range, setRange] = useState<NonNullable<DesktopRenderJob['range']>>('frame')
  const [autoSave, setAutoSave] = useState(false)
  const [focus, setFocus] = useState(defaultFocus)
  const [ao, setAo] = useState({ radius: 1, samples: 16 })
  const [passes, setPasses] = useState<RenderPass[]>(['beauty'])
  const [jobCamera, setJobCamera] = useState('')
  const [shots, setShots] = useState<ModelRenderShot[]>(source.boxShots?.shots??[])
  const [renderScope, setRenderScope] = useState<'scene' | 'only' | 'exclude'>('scene')
  const [requestedTime, setRequestedTime] = useState<number>()
  const [fps, setFps] = useState(source.boxShots?.fps??30)
  const [rangeEnd, setRangeEnd] = useState<number>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [gpuAlpha,setGpuAlpha] = useState(false)
  const canUseGpuAlpha = supportsTransparentToon(settings,renderer)
  const transparentToon = canUseGpuAlpha && gpuAlpha
  const [hdrError, setHdrError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pickingHdr, setPickingHdr] = useState(false)
  const operation = useRef<AbortController | undefined>()
  const acceptedRequest = useRef<ModelRenderProductionSource['startRequest']>()
  useEffect(() => () => operation.current?.abort(), [])
  useEffect(() => {
    const saved = source.recall?.job
    if (!saved) return
    setRange(saved.range ?? (saved.frameCount > 1 ? 'animation' : 'frame'))
    if (saved.shots) setShots(saved.shots.map(({ cameraId, firstFrame, lastFrame }) => ({ cameraId, firstFrame, lastFrame })))
    setRenderScope(saved.target?.mode === 'visible' ? 'scene' : saved.target?.mode ?? 'scene')
    setJobCamera(saved.cameraId ?? '')
    setGpuAlpha(!!saved.transparentToon)
    setFocus(saved.focus ?? defaultFocus)
    setAo(saved.ao ?? { radius: 1, samples: 16 })
    setPasses(deliveredPasses(saved))
    setRequestedTime(saved.startMs)
    setAutoSave(saved.autoSave ?? false)
    setFps(saved.fps)
    setRangeEnd(saved.frameCount)
    setError('')
    setStatus('')
  }, [source.recall])
  const visible = renderScope === 'scene' && !!source.selectedModel
  const mode = renderScope === 'scene' ? passes.includes('visibleMask') ? 'visible' : undefined : renderScope
  const target: ModelRenderTarget | undefined = mode && source.selectedModel ? { ...source.selectedModel, mode } : undefined
  const scopeError = renderScope !== 'scene' && !target ? 'Choose a model in Scene Explorer.'
    : target?.mode === 'only' && renderer !== 'cpu-embree' && !transparentToon ? 'Choose Transparent · GPU Toon or CPU · Embree.' : ''
  const cameraId = jobCamera || source.cameraId
  const camera = cameras.find(item => item.id === cameraId && item.renderable !== false)
  const cameraError = jobCamera ? (camera ? '' : 'The camera for this job is unavailable.') : cameraBlocker
  const background = transparentToon ? 'gpu-alpha' : settings.device === 'cpu' ? 'transparent' : env.visible && env.hdrHash ? 'hdri' : 'opaque'
  const sequence = range === 'animation'
  const cameraSequence = range === 'camera-sequence'
  const lastSourceFrame = source.durationMs > 0 ? Math.max(0, Math.ceil(source.durationMs * fps / 1000) - 1) : 1799
  const sequencePlan = planModelRenderSequence(shots,
    new Map(cameras.filter(camera => camera.renderable !== false).map(camera => [camera.id, camera.name])),
    lastSourceFrame)
  const shotOutput = cameraSequence ? sequencePlan.items.map(({ error: _error, ...shot }) => shot) : undefined
  const toMs = (frame: number) => frame * 1000 / fps
  // A partial applied cache can begin after zero. Preserve the prior
  // defaults until the user explicitly chooses an output time.
  const defaultTime = sequence ? 0 : source.timeMs
  const startMs = requestedTime === undefined ? defaultTime : source.recall ? requestedTime : Math.min(requestedTime, source.durationMs)
  const maxFrames = Math.max(1, Math.min(1800, Math.ceil((source.durationMs - startMs) * fps / 1000)))
  const count = cameraSequence ? sequencePlan.frameCount : sequence ? source.recall ? rangeEnd ?? maxFrames : Math.min(rangeEnd ?? maxFrames, maxFrames) : 1
  const rangeError = sequence && (source.durationMs <= 0 || startMs >= source.durationMs || count > maxFrames)
    ? 'Set a frame range within the current animation.' : ''
  const available = supportedPasses(settings.device === 'cpu', renderScope === 'only', transparentToon, visible, settings.shader, !!settings.gi, !!settings.transport)
  const passError = passes.includes('indirectDiffuse') && !settings.toonGI?.enabled ? 'Enable Toon GI or clear Indirect Diffuse in Render Layers.'
    : passes.some(pass => !available.includes(pass)) ? 'Check Render Layers. Data requires CPU. Specular and Reflection require PBR. Visible Mask requires a selected model in the full scene.'
    : estimatedFrameBytes(settings.width * settings.height, count, settings.device === 'cpu', passes, settings.toonFinish?.compactBeauty) > (capacity?.maxOutputBytes ?? MAX_OUTPUT_BYTES)
      ? 'Estimated frame data exceeds the storage budget. Free space or reduce the range, channels or resolution.' : ''
  const qualityError = !settings.transport || !capacity ? '' : !capacity.transport
    ? 'This local renderer lacks Transport v2. Update the runtime or turn off HDRI + Specular GI.'
    : settings.transport.denoise > 0 && !capacity.transport.oidn ? 'Full-frame denoise requires an OIDN build. Turn it off or update the runtime.' : ''
  const renderBlocker = blocker || qualityError || scopeError || passError || (cameraSequence ? sequencePlan.error : cameraError || rangeError)
  const set = (patch: Partial<ModelEnvironment>) => onEnvironment({ ...env, ...patch })

  /** Upload poses individually, then hand the immutable job to the queue.
   * Measure the submit result once. A successful submission precedes rendering. */
  const produce = async () => {
    if (operation.current || disabled || renderBlocker) return
    const api = desktopRender()!
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    setError('')
    setStatus('Preparing render…')
    let id: string | undefined
    let capture: ModelRenderCapture | undefined
    let submitted = false
    try {
      // Pin a single source revision and particle cache before capturing any
      // shot. Cover the source span while delivering only the ordered shots.
      const first = shotOutput ? Math.min(...shotOutput.map(shot => shot.firstFrame)) : 0
      const last = shotOutput ? Math.max(...shotOutput.map(shot => shot.firstFrame + shot.frameCount - 1)) : 0
      capture = await source.prepareCapture(shotOutput ? toMs(first) : startMs, fps,
        shotOutput ? last - first + 1 : count, controller.signal, target)
      controller.signal.throwIfAborted()
      id = await api.begin(...source.scope, { settings, transparentToon, renderer, fps, passes, focus: passes.includes('dof') ? focus : undefined, ao: passes.includes('ao') || passes.includes('sampleAO') ? ao : undefined, frameCount: count,
        modelSourceHash: capture.modelSourceHash,
        revision: source.revision, startMs: shotOutput ? toMs(shotOutput[0].firstFrame) : startMs,
        cameraId: cameraSequence ? undefined : cameraId, target, range, shots: shotOutput,
        cameraName: cameraSequence ? undefined : camera?.name,
        name: source.name, autoSave,
        restoreJobId: source.recall?.job.id,
        environment: { ...env, visible: background === 'hdri' } })
      let index = 0
      for (const shot of shotOutput ?? [{ cameraId, firstFrame: 0, frameCount: count }]) {
        for (let offset = 0; offset < shot.frameCount; offset++) {
          controller.signal.throwIfAborted()
          setStatus(`Preparing frame ${index + 1} of ${count}…`)
          const time = shotOutput ? toMs(shot.firstFrame + offset) : startMs + toMs(offset)
          const bytes = await capture.capture(time, settings.width, settings.height, shot.cameraId)
          controller.signal.throwIfAborted()
          await api.put(...source.scope, id, index++, bytes)
        }
      }
      controller.signal.throwIfAborted()
      await api.submit(...source.scope, id)
      submitted = true
      editorAnalytics.milestone('model_render_submitted', '3d_render')
      source.onReview(id)
      id = undefined
      setStatus('')
    } catch (failure) {
      if (id) await api.cancel(...source.scope, id).catch(() => undefined)
      setStatus(controller.signal.aborted ? 'Preparation cancelled.' : '')
      if (!controller.signal.aborted) {
        if (!submitted) editorAnalytics.milestone('model_render_submit_failed', '3d_render')
        setError((failure as Error).message)
      }
    } finally { capture?.release(); operation.current = undefined; setBusy(false) }
  }

  useEffect(() => {
    const request = source.startRequest
    if (!request || acceptedRequest.current === request) return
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

  const notice = error
    ? <p role="alert" className={`${styles.notice} ${styles.warning}`}>{error}</p>
    : <p role="status" className={styles.hint}>{status || renderBlocker}</p>

  return <>
    <fieldset className={styles.scroll} disabled={disabled || busy || pickingHdr}>
      {source.recall && <p role="status" className={`${styles.notice} ${styles.hint}`}>{source.recall.note ?? 'Render settings restored.'}</p>}
      {engineSettings}
      {cameraSettings}
      <section className={styles.group} aria-label="Render scope">
        <h3 className={styles.groupTitle}>Render scope</h3>
        <div className={styles.fields}>
          {!cameraSequence && <label className={styles.field}>Camera for this job
            <select value={jobCamera} onChange={event => setJobCamera(event.target.value)}>
              <option value="">Use active camera</option>
              {jobCamera && !camera && <option disabled value={jobCamera}>Unavailable camera</option>}
              {cameras.map(item => <option key={item.id} disabled={item.renderable === false} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
          <label className={styles.field}>Objects
            <select value={renderScope} onChange={event => setRenderScope(event.target.value as typeof renderScope)}>
              <option value="scene">Full scene</option>
              <option value="only">Selected model · transparent</option>
              <option value="exclude">Scene without selected model</option>
            </select>
          </label>
          {renderScope !== 'scene' && (source.selectedModel
            ? <p className={styles.hint}>{source.selectedModel.name}</p>
            : <button type="button" className={styles.button} onClick={source.onChooseModel}>Open Scene Explorer</button>)}
          <label className={styles.field}>Background
            <select value={background} onChange={event => {
              const value=event.target.value as typeof background
              setGpuAlpha(value==='gpu-alpha')
              onBackground(value==='gpu-alpha'?'opaque':value)
            }}>
              <option value="gpu-alpha" disabled={!canUseGpuAlpha}>Transparent · GPU Toon</option>
              <option value="transparent">Transparent · CPU</option>
              <option value="opaque" disabled={renderScope === 'only'}>Opaque · GPU</option>
              <option value="hdri" disabled={!env.hdrHash || renderScope === 'only'}>HDRI · GPU</option>
            </select>
          </label>
          <p className={styles.hint}>{renderScope === 'only' ? 'Choose transparent CPU or WebGL2 Toon (Material or Ramp).'
            : 'Background selects the engine shown. Environment lighting stays active.'}</p>
        </div>
      </section>
      <section className={styles.group} aria-label="Render range">
        <h3 className={styles.groupTitle}>Range</h3>
        <div className={styles.fields}>
          <label className={styles.field}>Source range
            <select value={range} onChange={event => {
              const next = event.target.value as typeof range
              if (next === 'camera-sequence' && !shots.length) {
                const camera = cameras.find(item => item.id === source.cameraId && item.renderable !== false)
                  ?? cameras.find(item => item.renderable !== false)
                setShots([{ cameraId: camera?.id ?? '', firstFrame: 0, lastFrame: 0 }])
              }
              setRange(next); setRequestedTime(undefined)
            }}>
              <option value="frame">Current frame</option><option value="animation" disabled={source.durationMs <= 0}>Animation</option>
              <option value="camera-sequence">Camera sequence</option>
            </select>
          </label>
          {!cameraSequence && (source.durationMs > 0 || source.recall) && <ModelNumber layout="column" label={sequence ? 'First frame time (ms)' : 'Render time (ms)'}
            value={startMs} min={0} max={sequence ? source.durationMs : Math.max(source.durationMs, startMs)} step={1}
            resetValue={Math.min(defaultTime, source.durationMs)} onChange={setRequestedTime} />}
          {(sequence || cameraSequence) && <ModelNumber layout="column" label="Frames per second" value={fps}
            min={1} max={120} step={1} integer onChange={next => { setFps(next); setRangeEnd(undefined) }} />}
          {sequence && <ModelNumber layout="column" label="Frame count" value={count} min={1} max={maxFrames}
            step={1} integer onChange={setRangeEnd} />}
          {cameraSequence && <ModelRenderShots shots={shots} cameras={cameras} lastFrame={lastSourceFrame}
            items={sequencePlan.items} frameCount={sequencePlan.frameCount} onChange={setShots} />}
          {cameraSequence && source.onBoxShots && <div className="flex flex-wrap gap-1 text-xs">
            <button type="button" className="rounded border border-slate-500 p-1" disabled={!!sequencePlan.error||!!disabled||busy}
              onClick={()=>source.onBoxShots?.({fps,shots})}>Use cuts in 2D box</button>
            {source.boxShots&&<button type="button" disabled={!!disabled||busy} onClick={()=>source.onBoxShots?.()}>Clear 2D cuts</button>}
          </div>}
          {cameraSequence && <ModelRenderSequencePreview shots={sequencePlan.items} fps={fps} count={sequencePlan.frameCount}
            disabled={!!sequencePlan.error || !!disabled || busy} visible={source.previewVisible} onPreview={source.onSequencePreview} />}
        </div>
      </section>
      <ModelRenderLayers transport={!!settings.transport} compactBeauty={settings.toonFinish?.compactBeauty} diffuse={!!settings.gi} indirect={settings.toonGI?.enabled} focus={focus} onFocus={setFocus} ao={ao} onAo={setAo} shader={settings.shader} transparentToon={transparentToon} passes={passes} onChange={setPasses} cpu={settings.device === 'cpu'}
        isolated={renderScope === 'only'} visibleTarget={visible ? source.selectedModel?.name : undefined} pixels={settings.width * settings.height} frames={count} />
      {capacity && <p className={styles.hint}>Output budget · {(capacity.maxOutputBytes / 1024 ** 3).toFixed(2)} GiB
        {capacity.pressure === 'critical' && ' · Low memory. Waiting between frames.'}</p>}
      {source.scope[0] && <label className={styles.check}>
        <input type="checkbox" checked={autoSave} onChange={event => setAutoSave(event.target.checked)} /> Save outputs to project automatically
      </label>}
      {children}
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
            <p className={styles.hint}>{settings.transport ? 'The HDRI illuminates surfaces. Desktop CPU keeps the background transparent.' : 'Use Background in Render scope to show the HDRI.'}</p>
          </>}
          {!settings.transport && <><label className={styles.split}>Sky color
            <input type="color" value={`#${env.skyColor.map(value => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`}
              onChange={event => {
                const color = parseInt(event.target.value.slice(1), 16)
                set({ skyColor: [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255] })
              }} />
          </label>
          <ModelNumber label="Sky strength" value={env.skyStrength} min={0} max={10} onChange={skyStrength => set({ skyStrength })} /></>}
        </div>
      </details>
    </fieldset>
    <div className={styles.footer}>
      {(status || error || renderBlocker) && notice}
      <button type="button" className={styles.primary} onClick={() => void produce()} disabled={disabled || !!renderBlocker || busy || pickingHdr}>
        <WelcomeIcon name="play" size={14} />{busy ? 'Preparing…' : cameraSequence ? 'Render camera sequence' : count === 1 ? 'Render frame' : `Render ${count} frames`}
      </button>
      {busy && <button type="button" className={styles.button} onClick={() => operation.current?.abort()}>Cancel preparation</button>}
    </div>
  </>
}
