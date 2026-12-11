'use client'

import { useEffect, useMemo, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { AssetElementMap } from '@/lib/renderer'
import {
  acquireRasterImage,
  acquireSequence,
  downloadOutput,
  type RasterBackground,
} from '@/lib/export'
import { probeChoronoRender, transferToChoronoRender, type ChoronoRenderStatus } from '@/lib/export/choronoRender/ChoronoRenderBridge'
import {
  preferredRenderBackend,
  renderArtifact,
  toChoronoRenderIntent,
  type RenderBackendId,
  type RenderCompletion,
  type RenderIntent,
} from '@/lib/export/render/RenderBackendSelection'
import { useSessionOutputFilename } from '@/components/editorSession/SessionOutputContext'
import { CalculationNumberInput } from '@/components/inputs/CalculationNumberInput'
import BaseExportDialog, { Field } from './BaseExportDialog'
import { useOutputOperation } from './hooks/useOutputOperation'
import { RenderPreview } from './RenderPreview'
import { resolveRasterTarget, type FinalRenderProfile } from '@/lib/export/raster/RasterTarget'
import { acquireIntegratedVideo, integratedVideoLimit } from '@/lib/export/render/IntegratedVideoOutput'
import { isDesktopEditor } from '@/components/desktop/desktopEnvironment'
import { selectRenderTimelines } from '@/lib/export/render/RenderTimelineSelection'
import { resolveSequenceFramePlan } from '@/lib/export/sequence/SequenceFramePlan'

interface Props {
  scene: ChronoScene
  assets: AssetElementMap
  currentTimeMs: number
  selectedTimelineId?: string
  onClose: () => void
  onCompleted?: (completion: RenderCompletion, warnings: string[]) => void
  onError?: (message: string) => void
  documentSignal?: AbortSignal
}

type ConnectionState = 'checking' | 'available' | 'unavailable'
type RenderPhase = 'idle' | 'rendering' | 'transferring'
const SCALES = [1, 2, 3, 4] as const
const CHORONO_MAX_DIMENSION = 4096
const CHORONO_MAX_FRAMES = 1800
const BUILTIN_MAX_FRAMES = 4096

/**
 * Unified final-output dialog with capability-aware backend selection.
 * Desktop uses built-in PNG and integrated MP4 with sequence fallback. The
 * existing web editor can still transfer to an authenticated companion.
 */
export default function RenderSettingsDialog({ scene, assets, currentTimeMs, selectedTimelineId, onClose,
  onCompleted, onError, documentSignal }: Props) {
  const sessionFilename = useSessionOutputFilename()
  const desktop = isDesktopEditor()
  const [intent, setIntent] = useState<RenderIntent>('video')
  const [backend, setBackend] = useState<RenderBackendId | null>(null)
  const [fps, setFps] = useState(Math.round(scene.composition.frameRate || 30))
  const [scale, setScale] = useState(1)
  const [profile, setProfile] = useState<FinalRenderProfile>('final-native')
  const [timelineId,setTimelineId]=useState(scene.stateMachines?.length?(selectedTimelineId||scene.timelines[0]?.id||''):'')
  const [workArea,setWorkArea]=useState(false)
  const [transparent, setTransparent] = useState(false)
  const [connection, setConnection] = useState<ConnectionState>('checking')
  const [status, setStatus] = useState<ChoronoRenderStatus>()
  const [error, setError] = useState('')
  const [connectionAttempt, setConnectionAttempt] = useState(0)
  const [phase, setPhase] = useState<RenderPhase>('idle')
  const operation = useOutputOperation(documentSignal)
  const { busy, cancelling, progress } = operation

  useEffect(() => {
    const controller = new AbortController()
    setConnection('checking')
    setBackend(null)
    void probeChoronoRender(controller.signal).then(report => {
      if(controller.signal.aborted)return
      setStatus(report)
      setConnection(report.available ? 'available' : 'unavailable')
      setBackend(preferredRenderBackend(report.available))
    }).catch(error => {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        setConnection('unavailable')
        setBackend('builtin')
      }
    })
    return () => controller.abort()
  }, [connectionAttempt])

  useEffect(() => { if (!busy) setPhase('idle') }, [busy])

  const integrated = desktop || status?.integrated === true
  const resolvedBackend = integrated && intent === 'still' ? 'builtin' : backend ?? 'builtin'
  const artifact = renderArtifact(resolvedBackend, intent)
  const timeline = scene.timelines.find(item=>item.id===timelineId)
  const renderScene = useMemo(()=>selectRenderTimelines(scene,timeline?[timeline.id]:undefined),[scene,timeline])
  const startTimeMs=workArea&&timeline?timeline.workAreaInMs??0:0
  const duration=timeline?.durationMs??scene.composition.durationMs
  const end=workArea&&timeline?timeline.workAreaOutMs??duration:duration
  const range={startTimeMs,endTimeMs:end>0?end:undefined}
  const width = Math.round(scene.composition.width * scale)
  const height = Math.round(scene.composition.height * scale)
  let videoFrames=0
  let rangeError:string|null=null
  try{videoFrames=resolveSequenceFramePlan(duration,fps,range).frameCount}
  catch(error){rangeError=error instanceof Error?error.message:String(error)}
  const selectedFrames = intent === 'still' ? 1 : videoFrames
  const frameLimit = !integrated && resolvedBackend === 'chorono' ? CHORONO_MAX_FRAMES : BUILTIN_MAX_FRAMES
  const fallback = integrated && intent === 'video' ? status?.available
    ? integratedVideoLimit(width,height,fps,videoFrames) : status?.message : undefined
  const background: RasterBackground = transparent ? 'transparent' : 'scene'
  let canvasBytes = 0
  let targetError: string | null = null
  try { canvasBytes = resolveRasterTarget(scene.composition, {width,height}, profile).canvasBytes }
  catch (error) { targetError = error instanceof Error ? error.message : String(error) }
  const selectionError=scene.stateMachines?.length&&!timeline?'Select an authored timeline to render a fixed frame or video.':null
  const validation = targetError ?? selectionError ?? (intent==='video'?rangeError:null) ?? (!integrated && resolvedBackend === 'chorono' && (width > CHORONO_MAX_DIMENSION || height > CHORONO_MAX_DIMENSION)
    ? `Chorono Render accepts dimensions up to ${CHORONO_MAX_DIMENSION} px.`
    : !integrated && resolvedBackend === 'chorono' && intent === 'video' && (width % 2 !== 0 || height % 2 !== 0)
      ? 'MP4 requires even pixel dimensions. Choose another scale or composition size.'
      : intent === 'video' && videoFrames > frameLimit
        ? `${resolvedBackend === 'chorono' ? 'Chorono Render' : 'Built-in renderer'} accepts at most ${frameLimit} frames; this render has ${videoFrames}.`
        : null)

  const fail = (message: string) => {
    setPhase('idle')
    setError(message)
    onError?.(message)
  }

  /** Render with the selected backend. Built-in output downloads immediately;
   * Chorono output transfers a managed PNG archive for final PNG/MP4 finishing. */
  async function handleRender() {
    if (!backend || connection === 'checking' || validation) return
    setPhase('rendering')
    setError('')

    if (resolvedBackend === 'builtin' && intent === 'still') {
      await operation.run(signal => acquireRasterImage(renderScene, assets, {
        format: 'png', timeMs: Math.max(0, currentTimeMs), scale, background, profile,
      }, { signal }), lease => {
        const filename = sessionFilename(lease.value.filename)
        downloadOutput(lease, value => value.blob, filename)
        onCompleted?.({ backend:'builtin', intent, artifact: 'png', frameCount: 1, filename }, lease.value.warnings)
        onClose()
      }, fail, 'png')
      return
    }

    if(integrated){
      await operation.run((signal,report)=>acquireIntegratedVideo(renderScene,{
        ...range,fps,scale,background,profile,encoder:status??{available:false,message:'Integrated Chorono Render is unavailable.'},
        onFinishing:()=>setPhase('transferring'),
      },{signal},report),lease=>{
        const {artifact,frameCount,warnings}=lease.value
        const filename=sessionFilename(lease.value.filename)
        downloadOutput(lease,value=>value.blob,filename)
        onCompleted?.({backend:artifact==='mp4'?'chorono':'builtin',intent,artifact,frameCount,filename},warnings)
        if(artifact==='mp4'||!warnings.length)onClose()
        else setError(warnings.join(' '))
        return { format: artifact === 'mp4' ? 'mp4' : 'sequence', stage: 'download' }
      },fail,'video')
      return
    }

    if (backend === 'builtin') {
      await operation.run((signal, report) => acquireSequence(renderScene, assets, {
        ...range,format: 'png', fps, scale, background, profile,
      }, { signal }, report), lease => {
        const filename = sessionFilename(lease.value.filename)
        downloadOutput(lease, value => value.blob, filename)
        onCompleted?.({ backend, intent, artifact: 'png-sequence', frameCount: lease.value.frameCount, filename }, lease.value.warnings)
        onClose()
      }, fail, 'sequence')
      return
    }

    await operation.run((signal, report) => acquireSequence(renderScene, assets, {
      format: 'png', fps, scale, background, profile,
      ...(intent === 'still' ? { startTimeMs: Math.max(0, currentTimeMs), frameCount: 1 } : range),
    }, { signal }, report), async (lease, context) => {
      setPhase('transferring')
      const title = scene.composition.id.trim() || 'Chorono 2D scene'
      const result = await transferToChoronoRender(lease.value.blob, {
        title, fps, intent: toChoronoRenderIntent(intent),
      }, context.signal)
      if (!context.isCurrent()) throw new DOMException('Render transfer cancelled', 'AbortError')
      onCompleted?.({ backend, intent, artifact, frameCount: result.frameCount }, lease.value.warnings)
      onClose()
      return { format: 'sequence', stage: 'handoff' }
    }, fail, intent === 'still' ? 'png' : 'video')
  }

  const percent = progress ? Math.round(progress.frame / progress.total * 100) : 0
  const statusMessage = connection === 'checking'
    ? 'Checking for Chorono Render…'
    : integrated
      ? status?.available ? `Chorono Render · Integrated · ${status.version} · ${status.encoder}`
        : status?.message ?? 'Integrated Chorono Render is unavailable.'
    : connection === 'available'
      ? backend === 'chorono'
        ? 'Chorono Render is connected and selected by default.'
        : 'Chorono Render is connected. Built-in renderer selected manually.'
      : 'Chorono Render was not found. Built-in renderer selected.'
  const statusTone = connection === 'available' ? 'border-emerald-700/60 bg-emerald-950/30 text-emerald-300'
    : connection === 'unavailable' ? 'border-amber-700/60 bg-amber-950/30 text-amber-200'
      : 'border-gray-700 bg-gray-800/60 text-gray-300'
  const primaryLabel = busy
    ? phase === 'transferring' ? integrated?'Encoding MP4…':'Sending…' : 'Rendering…'
    : integrated && intent === 'video' && !fallback ? 'Render MP4'
      : !integrated && backend === 'chorono' ? 'Continue in Chorono Render'
      : intent === 'still' ? 'Render PNG' : 'Render PNG Sequence'

  return (
    <BaseExportDialog title="Render Settings" helpTopic={integrated ? 'editor/desktop#render-a-2d-composition' : 'export/sequence'} onClose={onClose}
      closeDisabled={busy} maxWidth="max-w-lg" footer={<>
        <button type="button" onClick={busy ? operation.cancel : onClose} disabled={cancelling}
          className="min-h-11 rounded bg-gray-700 px-3 text-xs text-gray-200 hover:bg-gray-600 disabled:cursor-not-allowed disabled:opacity-50">
          {cancelling ? 'Cancelling…' : 'Cancel'}
        </button>
        <button type="button" onClick={() => void handleRender()}
          disabled={busy || !backend || connection === 'checking' || Boolean(validation)}
          className="min-h-11 rounded bg-indigo-600 px-4 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50">
          {primaryLabel}
        </button>
      </>}>
      {!integrated&&<fieldset disabled={busy || connection === 'checking'} className="mb-4">
        <legend className="mb-1.5 text-[10px] uppercase tracking-wide text-gray-500">Renderer</legend>
        <div className="grid grid-cols-2 gap-2">
          {([
            ['chorono', 'Chorono Render', connection === 'available' ? 'Connected · preferred' : 'Not installed or not running'],
            ['builtin', 'Built-in renderer', 'PNG stills · PNG sequence video'],
          ] as const).map(([value, label, description]) => {
            const unavailable = value === 'chorono' && connection !== 'available'
            return <label key={value}
              className={`min-h-16 rounded-md border p-3 text-left transition-colors focus-within:ring-2 focus-within:ring-indigo-400 ${
                unavailable ? 'cursor-not-allowed border-gray-800 bg-gray-900/50 text-gray-600' : 'cursor-pointer'
              } ${backend === value ? 'border-indigo-400 bg-indigo-950/50 text-white' : !unavailable ? 'border-gray-700 bg-gray-800/60 text-gray-300 hover:border-gray-500' : ''}`}>
              <input type="radio" name="render-backend" value={value} checked={backend === value}
                disabled={unavailable} onChange={() => setBackend(value)} className="sr-only" />
              <span className="block text-xs font-semibold">{label}</span>
              <span className="mt-1 block text-[11px] leading-4 text-gray-400">{description}</span>
            </label>
          })}
        </div>
      </fieldset>}

      <fieldset disabled={busy} className="mb-4">
        <legend className="mb-1.5 text-[10px] uppercase tracking-wide text-gray-500">Output</legend>
        <div className="grid grid-cols-2 gap-2">
          {([
            ['still', 'Current frame', 'Render the playhead as one PNG frame.'],
            ['video', 'Video', !fallback&&resolvedBackend === 'chorono' ? 'Finish as MP4 in Chorono Render.' : 'Download a PNG sequence ZIP.'],
          ] as const).map(([value, label, description]) => (
            <label key={value}
              className={`min-h-20 cursor-pointer rounded-md border p-3 text-left transition-colors focus-within:ring-2 focus-within:ring-indigo-400 ${
                intent === value ? 'border-indigo-400 bg-indigo-950/50 text-white' : 'border-gray-700 bg-gray-800/60 text-gray-300 hover:border-gray-500'
              }`}>
              <input type="radio" name="render-output" value={value} checked={intent === value}
                onChange={() => setIntent(value)} className="sr-only" />
              <span className="block text-xs font-semibold">{label}</span>
              <span className="mt-1 block text-[11px] leading-4 text-gray-400">{description}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {scene.timelines.length>0&&<Field label="Timeline">
        <select aria-label="Render timeline" value={timeline?.id??''} disabled={busy} onChange={event=>{setTimelineId(event.target.value);setWorkArea(false)}}
          className="min-h-11 w-full rounded border border-gray-600 bg-gray-800 px-2 text-xs text-gray-200 focus-visible:outline focus-visible:outline-blue-400">
          <option value="">All authored timelines</option>
          {scene.timelines.map(item=><option key={item.id} value={item.id}>{item.id}</option>)}
        </select>
        {intent==='video'&&timeline&&<label className="flex min-h-11 items-center gap-2 text-xs text-gray-200">
          <input type="checkbox" disabled={busy} checked={workArea} onChange={event=>setWorkArea(event.target.checked)} /> Work area only
        </label>}
      </Field>}

      <div className="grid grid-cols-2 gap-3">
        {intent === 'video' && <Field label="Frame rate">
          <CalculationNumberInput aria-label="Video frame rate" min={1} max={120} value={fps} disabled={busy}
            onChange={event => setFps(Math.min(120, Math.max(1, Math.round(Number(event.target.value) || 1))))}
            onCalculate={value => setFps(Math.min(120, Math.max(1, Math.round(value))))}
            className="min-h-9 w-full rounded border border-gray-600 bg-gray-800 px-2 text-xs text-gray-200 disabled:opacity-50" />
        </Field>}
        <Field label={`Resolution · ${width} × ${height}`}>
          <div className="grid grid-cols-4 gap-1" aria-label="Resolution scale">
            {SCALES.map(value => <button key={value} type="button" disabled={busy}
              aria-pressed={scale === value} onClick={() => setScale(value)}
              className={`min-h-9 rounded border text-[11px] disabled:opacity-50 ${scale === value
                ? 'border-indigo-400 bg-indigo-600 text-white' : 'border-gray-700 bg-gray-800 text-gray-300 hover:bg-gray-700'}`}>
              {value}×
            </button>)}
          </div>
        </Field>
      </div>

      <Field label="Quality">
        <select aria-label="Render quality" value={profile} onChange={event=>setProfile(event.target.value as FinalRenderProfile)} disabled={busy}
          className="min-h-11 w-full rounded border border-gray-600 bg-gray-800 px-2 text-xs text-gray-200 focus-visible:outline focus-visible:outline-blue-400">
          <option value="final-native">Final Native · draw at output size</option>
          <option value="final-high">Final High · 2× supersampling</option>
        </select>
      </Field>

      <Field label="Background">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs text-gray-300">
          <input type="checkbox" checked={transparent} disabled={busy}
            onChange={event => setTransparent(event.target.checked)} className="accent-indigo-500" />
          Transparent background
        </label>
        {!fallback && resolvedBackend === 'chorono' && intent === 'video' && transparent && <p className="mt-1 text-[11px] text-amber-300">
          MP4 has no alpha; Chorono Render composites transparent pixels on black.
        </p>}
      </Field>

      <RenderPreview scene={renderScene} assets={assets} timeMs={Math.max(0,currentTimeMs)} scale={scale}
        profile={profile} background={background} disabled={busy||Boolean(targetError)||Boolean(selectionError)} documentSignal={documentSignal} />

      <div className={`mb-3 rounded-md border px-3 py-2 text-[11px] ${statusTone}`} role="status" aria-live="polite" aria-atomic="true">
        <div className="flex items-center justify-between gap-3">
          <span>{statusMessage}</span>
          {connection === 'unavailable' && <button type="button" disabled={busy}
            onClick={() => setConnectionAttempt(value => value + 1)}
            className="shrink-0 rounded border border-amber-600 px-2 py-1 text-amber-100 hover:bg-amber-900/50 disabled:opacity-50">
            Retry
          </button>}
        </div>
      </div>

      {validation && <p role="alert" className="mb-3 rounded border border-red-800 bg-red-950/40 px-3 py-2 text-[11px] text-red-200">
        {validation}
      </p>}
      {error&&<details className="mb-3 rounded border border-amber-700 px-2 py-1 text-xs text-amber-100">
        <summary className="min-h-9 cursor-pointer py-2">Render details</summary><p role="status">{error}</p>
      </details>}

      <div className="mb-3 text-[11px] leading-4 text-gray-400">
        {selectedFrames.toLocaleString()} PNG {selectedFrames === 1 ? 'frame' : 'frames'} · {width} × {height}
        {intent === 'still' ? ` · playhead ${Math.max(0, currentTimeMs).toFixed(0)} ms` : ` · ${fps} FPS`}
        {intent==='video'&&` · ${(Math.max(0,end-startTimeMs)/1000).toFixed(2)} s`}
        {canvasBytes>0&&` · ${(canvasBytes/1024**2).toFixed(1)} MiB frame surfaces`}
        <p className="mt-1 text-gray-400">{fallback ? `${fallback} PNG sequence will be used.` : integrated && intent==='video'
          ? 'MP4 · H.264 · video only'
          : resolvedBackend === 'chorono'
          ? 'Frames are prepared here. Final PNG/MP4 encoding and file saving happen in Chorono Render.'
          : intent === 'still'
            ? 'The built-in renderer downloads a PNG directly.'
            : 'The built-in renderer downloads a PNG sequence ZIP. Start Chorono Render to finish an MP4.'}</p>
      </div>

      {busy && <div className="mb-2" role="status" aria-live="polite">
        <div className="h-2 overflow-hidden rounded bg-gray-800" role="progressbar"
          aria-label={phase === 'transferring' ? integrated?'Encoding MP4':'Sending frames to Chorono Render' : 'Rendering frames'}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={phase === 'transferring' ? undefined : percent}>
          <div className={`h-full bg-indigo-500 transition-[width] motion-reduce:transition-none ${phase === 'transferring' ? 'w-full motion-safe:animate-pulse' : ''}`}
            style={phase === 'rendering' ? { width: `${percent}%` } : undefined} />
        </div>
        <p className="mt-1 text-[10px] tabular-nums text-gray-400">
          {phase === 'transferring' ? integrated?'Encoding MP4…':'Sending rendered frames…' : `${progress?.frame ?? 0} / ${progress?.total ?? selectedFrames} frames (${percent}%)`}
        </p>
      </div>}
    </BaseExportDialog>
  )
}
