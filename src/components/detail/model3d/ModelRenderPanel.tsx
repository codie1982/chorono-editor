'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { DesktopRenderer } from '@/components/desktop/desktopRender'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelResourceLookup } from '@/lib/model3d/inspection/types'
import { balancedPbrLighting, defaultModelRenderSettings, legacyPbrLighting, modelRenderIntegerLimits, supportsToonGI, type ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { activeSceneCamera } from '@/lib/model3d/source/modelSceneObjects'
import { defaultModelEnvironment } from '@/lib/model3d/renderSettings/modelEnvironment'
import { TransportFields } from './TransportFields'
import { RenderMaterialLink, type RenderSlotSelection } from './material/RenderMaterialLink'
import { ModelRenderFrameSettings } from './ModelRenderFrameSettings'
import { ToonFinishFields } from './ToonFinishFields'
import { InkHistoryFields } from './InkHistoryFields'
import { IndirectLightingFields } from './IndirectLightingFields'
import { changeRenderDevice } from '@/lib/model3d/renderSettings/giPreferences'
import { ModelNumber } from './ModelNumber'
import { ServerRenderPanel } from './ServerRenderPanel'
import { ModelRenderProduction, renderEngineLabels, type ModelRenderCapture, type ModelRenderProductionSource } from './ModelRenderProduction'
import styles from './ModelRenderWorkspace.module.css'

/** Set up final output using either the native queue or the browser frame service. */
export function ModelRenderPanel({ data, resource, lookup, onChange, disabled, production, selectedMaterial, sceneSettings, cameraControls, onFrameFromView, onCameraChange, onAddCameraFromView,
  prepareRenderCapture, renderTimeMs = 0, projectName = 'Chorono', durationMs = 0 }: {
  projectName?: string; durationMs?: number
  data: Model3DData; resource?: Model3DResource; lookup: ModelResourceLookup
  onChange(data: Model3DData): void; disabled?: boolean; production?: ModelRenderProductionSource; sceneSettings?: ReactNode
  prepareRenderCapture?: ModelRenderProductionSource['prepareCapture']
  renderTimeMs?: number
  onAddCameraFromView?(): void
  onFrameFromView?(): void
  onCameraChange?(): void
  selectedMaterial?: RenderSlotSelection
  cameraControls?: ReactNode
}) {
  const [destination,setDestination] = useState<'initial' | 'local' | 'remote'>('initial')
  const remote = destination === 'remote'
  const local = data.render ?? defaultModelRenderSettings()
  const value = remote ? { ...local, device:'cpu' as const } : local
  const [gpuRenderer, setGpuRenderer] = useState<Exclude<DesktopRenderer, 'cpu-embree'>>('gpu-webgl2')
  useEffect(() => {
    const renderer = production?.recall?.job.settings.renderer
    if (renderer && renderer !== 'cpu-embree') setGpuRenderer(renderer)
  }, [production?.recall])
  const renderer = value.device === 'cpu' ? 'cpu-embree' : gpuRenderer
  const clustered = renderer === 'gpu-webgpu-clustered' || renderer === 'gpu-webgpu-chorono'
  const gpuBackendError = production && clustered && (value.shader !== 'pbr' || value.antiAliasing !== 'standard')
    ? 'This GPU renderer requires PBR and Standard anti-aliasing.' : ''
  const cameras = data.sceneObjects?.objects.filter(object => object.kind === 'camera') ?? []
  const activeCamera = activeSceneCamera(data)
  const cameraBlocker = activeCamera ? '' : cameras.length ? 'Choose an enabled output camera.' : 'Add a camera from the viewport view to render this scene.'
  const blocker = !resource?.exportGlb ? 'The scene is still preparing.' : gpuBackendError
  const [available, setAvailable] = useState<boolean | null>(null)
  const [serviceState, setServiceState] = useState('checking')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ url: string; name: string } | null>(null)
  const abort = useRef<AbortController | null>(null)
  const resultUrl = useRef<string | null>(null)
  /** The server displays a CPU projection. Apply shared edits to the saved local
   * renderer so changing a remote field never switches the local GPU to CPU. */
  const set = (patch: Partial<ModelRenderSettings>) => {
    const next={...local,...patch}
    if(!next.toonFinish)delete next.toonFinish
    if(!next.history||next.device!=='cpu'||next.shader!=='toon')delete next.history
    onChange({...data,render:changeRenderDevice(next)})
  }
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
            onChange={event => {
              onChange({ ...data, sceneObjects: { ...data.sceneObjects!, activeCameraId: event.target.value || undefined } })
              onCameraChange?.()
            }}>
            <option value="">Choose a camera</option>
            {cameras.map(camera => <option key={camera.id} value={camera.id} disabled={camera.renderable === false}>{camera.name}</option>)}
          </select>
        </label>
        {!cameras.length && onAddCameraFromView && <button type="button" className={styles.button}
          disabled={disabled || (data.sceneObjects?.objects.length ?? 0) >= 64} onClick={onAddCameraFromView}>Add Camera from View</button>}
        {activeCamera && onFrameFromView && <button type="button" className={styles.button} onClick={onFrameFromView}>Set camera from viewport</button>}
        {cameraControls && <details className={styles.group}><summary>Camera controls</summary>{cameraControls}</details>}
        <ModelRenderFrameSettings width={value.width} height={value.height} onSize={set} />
        {!integrated && !remote && choice('Format', 'format', [['png', 'PNG'], ['jpeg', 'JPEG'], ['webp', 'WebP']], value.format)}
      </div>
    </section>
  const engineSettings = <>
  <section className={styles.group} aria-label="Renderer">
    <div className={styles.fields}>
      {remote ? null : integrated ? <label className={styles.field}>Render engine
        <select value={renderer} onChange={event => {
          const engine = event.target.value as DesktopRenderer
          if (engine === 'cpu-embree') set({ device: 'cpu' })
          else {
            setGpuRenderer(engine)
            set(engine === 'gpu-webgl2' ? { device: 'gpu' } : { device: 'gpu', shader: 'pbr', antiAliasing: 'standard' })
          }
        }}>
          {Object.entries(renderEngineLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label> : choice('Render engine', 'device', [['gpu', 'GPU · WebGL2'], ['cpu', 'CPU · Embree']], value.device)}
      {clustered ? <p className={styles.hint}>PBR · Standard AA. Requires opaque front-sided materials with standard UV coordinates.</p>
        : choice('Shader', 'shader', [['pbr', 'PBR'], ['toon', 'Toon']], value.shader)}
      {!remote && value.shader === 'toon' && <p className={styles.hint} role="note">
        {value.device === 'gpu'
          ? 'WebGL2 uses its own lighting and outlines. Choose CPU · Embree for Face Shadow SDF, Diffuse GI and stroke stabilization.'
          : 'Switching to GPU clears CPU finish and stroke history. Save the scene first to keep those settings.'}
      </p>}
      <RenderMaterialLink selection={selectedMaterial} settings={value} integrated={integrated && !remote} />
    </div>
  </section>
    {!remote && integrated && value.device === 'cpu' && value.shader === 'pbr' &&
      <TransportFields settings={value} selection={selectedMaterial} onChange={render => onChange({...data,render})}/>}
    {!remote && !value.transport && (supportsToonGI(value, renderer) || (integrated && value.device === 'cpu') || !!value.gi) &&
      <IndirectLightingFields integrated={integrated} settings={value} onChange={render => onChange({...data,render})} />}
  </>
  const settings = <>
    {integrated && !remote && value.device==='cpu' && value.shader==='toon' &&
      <>
        <ToonFinishFields value={value} onChange={toonFinish=>set({toonFinish})}/>
        <InkHistoryFields value={value} onChange={history=>set({history})}/>
      </>}
    <details className={styles.group}>
      <summary>Quality <small>{value.device === 'cpu' ? `${value.samples} samples` : value.antiAliasing === 'high' ? 'High AA' : 'Standard AA'}</small></summary>
      <div className={styles.fields}>
        {!clustered && choice('Anti-aliasing', 'antiAliasing', [['standard', 'Standard'], ['high', 'High']], value.antiAliasing)}
        {value.device === 'cpu' && <>
          <ModelNumber label="Samples per pixel" value={value.samples} {...modelRenderIntegerLimits.samples} onChange={samples => set({ samples })} />
          {!remote && <ModelNumber label="CPU threads · 0 = auto" value={value.threads} {...modelRenderIntegerLimits.threads} onChange={threads => set({ threads })} />}
        </>}
        {value.device === 'cpu' && value.shader === 'toon' && <p className={styles.hint}>{integrated && !remote
          ? 'CPU · Material Output controls the ramp per slot. Unassigned lit surfaces use Soft Toon. GPU profiles are inactive.'
          : 'CPU service · GLB materials only. Slot ramps require Desktop CPU. GPU profiles are inactive.'}</p>}
        {value.device === 'gpu' && value.shader === 'toon' && choice('Toon profile', 'toonProfile',
          [['linear', 'Linear lighting · v5'], ['geometry', 'Geometry contours · v4'], ['ramp', 'Color ramp · v3'], ['material', 'Material contours · v2'], ['legacy', 'Legacy contours · v1']], value.toonProfile)}
        {value.device === 'gpu' && value.shader === 'toon' && value.toonProfile === 'linear' &&
          <p className={styles.hint}>{integrated && !remote
            ? 'Desktop · Composite uses slot ramps, shadows, face masks and regional ink and paint. Use CPU for blended contour surfaces, diagnostic views and Diffuse GI.'
            : 'Service · GLB lighting only. Use local Desktop for Toon slot overrides.'}</p>}
        {value.device === 'gpu' && value.shader === 'toon' && value.toonProfile === 'geometry' &&
          <p className={styles.hint}>Edit silhouette, depth and crease in Material Output. Requires WebGL2 float targets. Use CPU for blended surfaces and painted regions.</p>}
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
      <div className={styles.tabs} role="group" aria-label="Render destination">
        <button type="button" aria-pressed={!remote} onClick={() => setDestination('local')}>Local</button>
        <button type="button" aria-pressed={remote} disabled={busy} onClick={() => setDestination('remote')}>Render on server</button>
      </div>
    </header>
    {destination !== 'initial' && <div style={{display:remote ? 'contents' : 'none'}}>
      <ServerRenderPanel settings={value} request={remote ? production?.startRequest : undefined} prepare={production?.prepareCapture ?? prepareRenderCapture}
      project={production?.name ?? projectName} timeMs={renderTimeMs} durationMs={production?.durationMs ?? durationMs}
      disabled={disabled} blocker={value.transport ? 'Transport v2 requires Local CPU. Turn it off before using the server.' : cameraBlocker || blocker}>
      {remote && <>{engineSettings}{cameraSettings}{settings}</>}
      </ServerRenderPanel>
    </div>}
    {remote ? null : production ? <ModelRenderProduction source={production} settings={value} environment={data.renderEnvironment}
      onBackground={background => {
        const device = background === 'transparent' ? 'cpu' : 'gpu'
        onChange({ ...data, render: changeRenderDevice({ ...value, device }),
          renderEnvironment: { ...(data.renderEnvironment ?? defaultModelEnvironment()), visible: background === 'hdri' } })
      }}
      onEnvironment={renderEnvironment => onChange({ ...data, renderEnvironment })} disabled={disabled} blocker={blocker} cameraBlocker={cameraBlocker} cameras={cameras}
      renderer={renderer} engineSettings={engineSettings} cameraSettings={cameraSettings}>{settings}</ModelRenderProduction> : <>
      <fieldset className={styles.scroll} disabled={disabled || busy}>
        {engineSettings}{cameraSettings}{settings}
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
        {(cameraBlocker || blocker || reason && available) && <p role="status" className={styles.hint}>{cameraBlocker || blocker || reason}</p>}
        <button type="button" onClick={() => void render()} disabled={disabled || !available || !!(cameraBlocker || blocker) || busy} className={styles.primary}>
          {busy ? 'Rendering…' : 'Render frame'}
        </button>
        {busy && <button type="button" onClick={() => abort.current?.abort()} className={styles.button}>Cancel render</button>}
      </div>
    </>}
  </section>
}
