'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelResourceLookup } from '@/lib/model3d/inspection/types'
import { balancedPbrLighting, defaultModelRealtimeStatus, defaultModelRenderSettings, legacyPbrLighting, modelRenderIntegerLimits, type ModelRealtimeEngine, type ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { canProbeModelClustered } from '@/lib/model3d/render/ModelClusteredPreview'
import { activeSceneCamera } from '@/lib/model3d/source/modelSceneObjects'
import { ModelNumber } from './ModelNumber'
import { ModelRenderProduction, type ModelRenderCapture, type ModelRenderProductionSource, type RenderInspectorView } from './ModelRenderProduction'
import styles from './ModelRenderWorkspace.module.css'

const staticRealtimeStatus = () => defaultModelRealtimeStatus
const noRealtimeSubscription = () => () => {}

/** Organize authored render settings and live engine preferences. The
 * browser fallback retains its single-frame service and download. */
export function ModelRenderPanel({ data, resource, lookup, onChange, disabled, production, sceneSettings, onLiveView, onAddCameraFromView,
  prepareRenderCapture, renderTimeMs = 0 }: {
  data: Model3DData; resource?: Model3DResource; lookup: ModelResourceLookup
  onChange(data: Model3DData): void; disabled?: boolean; production?: ModelRenderProductionSource; sceneSettings?: ReactNode
  prepareRenderCapture?: ModelRenderProductionSource['prepareCapture']
  renderTimeMs?: number
  onLiveView?(): void
  onAddCameraFromView?(): void
}) {
  const value = data.render ?? defaultModelRenderSettings()
  const [view, setView] = useState<RenderInspectorView>('image')
  const [canTryWebGpu, setCanTryWebGpu] = useState(false)
  const realtimeEngine = data.realtimeEngine ?? 'gpu-webgl2'
  const activeEngine = useSyncExternalStore(resource?.subscribeRealtime ?? noRealtimeSubscription,
    resource?.realtimeStatus ?? staticRealtimeStatus, staticRealtimeStatus)
  const cameras = data.sceneObjects?.objects.filter(object => object.kind === 'camera') ?? []
  const activeCamera = activeSceneCamera(data)
  const blocker = !activeCamera ? (cameras.length ? 'Choose an enabled output camera.' : 'Add a camera from the viewport view to render this scene.')
    : !resource?.exportGlb ? 'The scene is still preparing.' : ''
  const [available, setAvailable] = useState<boolean | null>(null)
  const [serviceState, setServiceState] = useState('checking')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ url: string; name: string } | null>(null)
  const abort = useRef<AbortController | null>(null)
  const resultUrl = useRef<string | null>(null)
  const set = (patch: Partial<ModelRenderSettings>) => onChange({ ...data, render: { ...value, ...patch } })
  const checkConnection = useCallback(() => {
    setServiceState('checking')
    fetch('/api/model3d/render', { cache: 'no-store' }).then(response => response.json()).then(status => {
      setAvailable(status.available === true); setServiceState(status.state || 'error')
      setReason(status.available ? '' : status.reason || 'Chorono Render is not ready.')
    }).catch(() => { setAvailable(false); setServiceState('error'); setReason('Could not check the local renderer.') })
  }, [])
  const integrated = !!production
  useEffect(() => {
    if (integrated) return
    checkConnection()
    window.addEventListener('focus', checkConnection)
    return () => { window.removeEventListener('focus', checkConnection); abort.current?.abort(); if (resultUrl.current) URL.revokeObjectURL(resultUrl.current) }
  }, [checkConnection, integrated])
  useEffect(() => { setCanTryWebGpu(canProbeModelClustered()) }, [])
  useEffect(() => { if (production?.startRequest) setView('image') }, [production?.startRequest])

  /** Submit one frozen output pose and, when configured, its pinned baked particles. */
  const render = async () => {
    if (!resource?.exportGlb || !activeCamera || busy || disabled) return
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    setReason('Preparing frame…')
    let capture: ModelRenderCapture | undefined
    try {
      if (prepareRenderCapture) capture = await prepareRenderCapture(renderTimeMs, 30, 1, controller.signal)
      else if (data.simulation?.systems.some(system => system.playback?.enabled !== false)) {
        throw new Error('3D particle playback is unavailable for this Render source.')
      }
      controller.signal.throwIfAborted()
      const glb = capture ? await capture.capture(renderTimeMs, value.width, value.height)
        : await resource.exportGlb(data, value.width, value.height, lookup, [])
      capture?.release()
      capture = undefined
      controller.signal.throwIfAborted()
      const body = new FormData()
      body.set('scene', new Blob([new Uint8Array(glb)], { type: 'model/gltf-binary' }), 'scene.glb')
      body.set('settings', JSON.stringify(value))
      setReason('Rendering…')
      const response = await fetch('/api/model3d/render', { method: 'POST', body, signal: controller.signal })
      if (!response.ok) { const error = await response.json(); throw new Error(error.error || 'Render failed.') }
      const warnings = decodeURIComponent(response.headers.get('X-Chorono-Render-Warnings') || '')
      const blob = await response.blob()
      controller.signal.throwIfAborted()
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current)
      const url = URL.createObjectURL(blob)
      resultUrl.current = url
      setResult({ url, name: `chorono-3d.${value.format === 'jpeg' ? 'jpg' : value.format}` })
      setReason(warnings || 'Rendered frame ready.')
    } catch (error) { setReason(controller.signal.aborted ? 'Render cancelled.' : (error as Error).message) }
    finally { capture?.release(); if (abort.current === controller) abort.current = null; setBusy(false) }
  }

  const choice = <T extends string>(label: string, field: keyof ModelRenderSettings, options: readonly [T, string][], selected: T) =>
    <label className={styles.field}>{label}
      <select value={selected} onChange={event => set({ [field]: event.target.value })}>
        {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
    </label>
  const cameraSettings = <section className={styles.group} aria-label="Camera and frame">
      <h3 className={styles.groupTitle}>Camera and frame</h3>
      <div className={styles.fields}>
        <label className={styles.field}>Render camera
          <select value={data.sceneObjects?.activeCameraId ?? ''} disabled={!cameras.length}
            onChange={event => onChange({ ...data, sceneObjects: { ...data.sceneObjects!, activeCameraId: event.target.value || undefined } })}>
            <option value="">Choose a camera</option>
            {cameras.map(camera => <option key={camera.id} value={camera.id} disabled={camera.renderable === false}>{camera.name}</option>)}
          </select>
        </label>
        {!cameras.length && onAddCameraFromView && <button type="button" className={styles.button}
          disabled={disabled || (data.sceneObjects?.objects.length ?? 0) >= 64} onClick={onAddCameraFromView}>Add Camera from View</button>}
        <div className={styles.pair}>
          <ModelNumber layout="column" label="Width (px)" value={value.width} {...modelRenderIntegerLimits.resolution} onChange={width => set({ width })} />
          <ModelNumber layout="column" label="Height (px)" value={value.height} {...modelRenderIntegerLimits.resolution} onChange={height => set({ height })} />
        </div>
        {!integrated && choice('Format', 'format', [['png', 'PNG'], ['jpeg', 'JPEG'], ['webp', 'WebP']], value.format)}
      </div>
    </section>
  const settings = <>
    <section className={styles.group} aria-label="Renderer">
      <h3 className={styles.groupTitle}>Renderer</h3>
      <div className={styles.fields}>
        {choice('Image engine', 'device', [['gpu', integrated ? 'GPU' : 'GPU · WebGL2'], ['cpu', 'CPU · Embree']], value.device)}
        {choice('Shader', 'shader', [['pbr', 'PBR'], ['toon', 'Toon']], value.shader)}
      </div>
    </section>
    <details className={styles.group}>
      <summary>Quality <small>{value.device === 'cpu' ? `${value.samples} samples` : value.antiAliasing === 'high' ? 'High AA' : 'Standard AA'}</small></summary>
      <div className={styles.fields}>
        {choice('Anti-aliasing', 'antiAliasing', [['standard', 'Standard'], ['high', 'High']], value.antiAliasing)}
        {value.device === 'cpu' && <>
          <ModelNumber label="Samples per pixel" value={value.samples} {...modelRenderIntegerLimits.samples} onChange={samples => set({ samples })} />
          <ModelNumber label="CPU threads · 0 = auto" value={value.threads} {...modelRenderIntegerLimits.threads} onChange={threads => set({ threads })} />
        </>}
        {value.device === 'gpu' && value.shader === 'toon' && choice('Toon profile', 'toonProfile',
          [['ramp', 'Color ramp · v3'], ['material', 'Material contours · v2'], ['legacy', 'Legacy contours · v1']], value.toonProfile)}
      </div>
    </details>
    {value.device === 'gpu' && value.shader === 'pbr' && <details className={styles.group}>
      <summary>PBR studio lighting</summary>
      <div className={styles.fields}>
        <label className={styles.field}>PBR lighting preset
          <select value={value.pbrProfile} onChange={event => set({ pbrProfile: event.target.value as ModelRenderSettings['pbrProfile'],
            ...(event.target.value === 'legacy' ? legacyPbrLighting : balancedPbrLighting) })}>
            <option value="balanced">Balanced</option><option value="legacy">Legacy studio</option>
          </select>
        </label>
        <ModelNumber label="Exposure (EV)" value={value.pbrExposure} min={-6} max={6} onChange={pbrExposure => set({ pbrExposure })} />
        <ModelNumber label="Ambient multiplier" value={value.pbrAmbient} min={0} max={4} onChange={pbrAmbient => set({ pbrAmbient })} />
        <ModelNumber label="Directional multiplier" value={value.pbrDirectional} min={0} max={4} onChange={pbrDirectional => set({ pbrDirectional })} />
        <ModelNumber label="Environment strength" value={value.pbrEnvironment} min={0} max={4} onChange={pbrEnvironment => set({ pbrEnvironment })} />
        <button type="button" className={styles.button} onClick={() => set({ pbrProfile: 'balanced', ...balancedPbrLighting })}>Reset to balanced</button>
      </div>
    </details>}
    {sceneSettings && <details className={styles.group}><summary>Scene controls</summary><div className={styles.fields}>{sceneSettings}</div></details>}
  </>

  return <section aria-label="Chorono Render settings" className={styles.panel}>
    <header className={styles.header}>
      <h2>Render settings</h2>
      <div role="group" aria-label="Render inspector view" className={styles.tabs}>
        <button type="button" aria-pressed={view === 'image'} onClick={() => setView('image')}>Final render</button>
        <button type="button" aria-pressed={view === 'realtime'} onClick={() => { setView('realtime'); onLiveView?.() }}>Live view</button>

      </div>
    </header>
    {view === 'realtime' && <div className={styles.scroll}>
      <section className={styles.group} aria-label="Viewport engine">
        <h3 className={styles.groupTitle}>Viewport engine</h3>
        <div className={styles.fields}>
          <label className={styles.field}>Real-time engine
            <select value={realtimeEngine} disabled={disabled}
              onChange={event => onChange({ ...data, realtimeEngine: event.target.value as ModelRealtimeEngine })}>
              <option value="gpu-webgl2">GPU · WebGL2</option>
              <option value="gpu-webgpu-clustered" disabled={!canTryWebGpu && realtimeEngine !== 'gpu-webgpu-clustered'}>GPU · WebGPU Clustered (Experimental)</option>
            </select>
          </label>
          <p role="status" className={styles.hint}>{realtimeEngine === 'gpu-webgl2' ? 'GPU · WebGL2 active.'
            : activeEngine.engine === 'gpu-webgpu-clustered' ? 'GPU · WebGPU Clustered active.'
            : activeEngine.reason ? `GPU · WebGL2 active. ${activeEngine.reason}` : 'GPU · WebGL2 active while WebGPU prepares.'}</p>
          {!canTryWebGpu && realtimeEngine === 'gpu-webgl2' && <p className={styles.hint}>WebGPU is unavailable on this device.</p>}
        </div>
      </section>
    </div>}
    {production ? <ModelRenderProduction source={production} settings={value} environment={data.renderEnvironment}
      onEnvironment={renderEnvironment => onChange({ ...data, renderEnvironment })} disabled={disabled} blocker={blocker}
      view={view} cameraSettings={cameraSettings}>{settings}</ModelRenderProduction> : view === 'image' && <>
      <fieldset className={styles.scroll} disabled={disabled || busy}>
        {cameraSettings}{settings}
        {!available && <div className={styles.empty}>
          <p role="status">{serviceState === 'checking' ? 'Checking the local renderer…' : reason}</p>
          {available === false && <button type="button" className={styles.button} onClick={checkConnection}>Check connection</button>}
        </div>}
        {result && <div className={styles.fields}>
          <img src={result.url} alt="Rendered 3D frame" />
          <a href={result.url} download={result.name} className={styles.button}>Download {result.name}</a>
        </div>}
      </fieldset>
      <div className={styles.footer}>
        {(blocker || reason && available) && <p role="status" className={styles.hint}>{blocker || reason}</p>}
        <button type="button" onClick={() => void render()} disabled={disabled || !available || !!blocker || busy} className={styles.primary}>
          {busy ? 'Rendering…' : 'Render frame'}
        </button>
        {busy && <button type="button" onClick={() => abort.current?.abort()} className={styles.button}>Cancel render</button>}
      </div>
    </>}
  </section>
}
