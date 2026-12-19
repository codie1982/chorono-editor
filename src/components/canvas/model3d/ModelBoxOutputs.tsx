'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { desktopRender, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'
import { useRenderFrame } from '@/components/detail/model3d/useRenderFrame'
import ScrubInput from '@/components/inputs/ScrubInput'
import { modelBoxOutput, modelBoxSourceHash, type ModelBoxOutput } from '@/lib/model3d/render/modelBoxOutput'
import { selectModelBoxPicture } from '@/lib/model3d/source/modelBoxSizing'
import type { Asset, Layer } from '@/lib/types'
import { ActiveSequence, JobSequence, StoredSequence } from './ModelBoxSequence'
import { applyModelBoxSequence } from './modelBoxSequenceCommand'
import type { SequenceMask } from '@/lib/model3d/render/boxSequence/archive'
import { applyModelBoxOutput } from './modelBoxOutputCommand'
import type { QuickRenderHost } from './quickModelRender'

const button = 'min-h-7 rounded border border-slate-600 px-2 py-1 text-xs hover:bg-slate-700 disabled:opacity-50 focus-visible:outline-sky-300'
const pageSize = 5

/** Historical jobs without a model fingerprint cannot prove freshness. */
function OutputInfo({ output, hash, width, height }: { output: ModelBoxOutput; hash: string; width?: number; height?: number }) {
  const stale = !!output.sourceHash && output.sourceHash !== hash
  return <div className="min-w-0 break-words">
    <div>{output.cameraName || 'Scene camera'} · frame {output.frame}</div>
    <div className="tabular-nums text-slate-300">{width} × {height} px</div>
    <span className={stale ? 'text-amber-200' : 'text-slate-300'}>
      {stale ? 'Source changed' : output.sourceHash ? 'Up to date' : 'Source unverified'}
    </span>
  </div>
}

/** Read only a thumbnail until the user chooses a frame. Sequence controls
 * use a one-based index, while the native queue and saved metadata use zero. */
function OutputRow({ scope, job, hash, disabled, apply, layer, jobs, sequence }: {
  layer: Layer; jobs: DesktopRenderJob[]; sequence(mask?:SequenceMask):void
  scope: RenderScope; job: DesktopRenderJob; hash: string; disabled?: boolean; apply(index: number): void
}) {
  const [index, setIndex] = useState(0)
  const thumbnail = useRenderFrame(scope, job.id, index, 'thumbnail')
  const output = modelBoxOutput(scope[1], job, index)
  return <li className="grid min-w-0 gap-2 border-b border-slate-700 py-2">
    <div className="flex flex-wrap items-center gap-2">
      {thumbnail?.url && <img src={thumbnail.url} width={76} height={48} className="h-12 w-20 rounded bg-slate-950 object-contain" alt="Render thumbnail" />}
      <OutputInfo output={output} hash={hash} width={job.settings.width} height={job.settings.height} />
    </div>
    {thumbnail?.error && <span className="break-words text-amber-200">Preview unavailable</span>}
    {job.completed > 1 && <div className="grid grid-cols-2 items-center gap-2">
      <span>Frame of {job.completed}</span>
      <ScrubInput integer fieldLabel="Output frame" value={index + 1} step={1} min={1} max={job.completed}
        resetValue={1} onChange={value => setIndex(Math.round(value) - 1)} />
    </div>}
    <button type="button" disabled={disabled} className={button} onClick={() => apply(index)}>{job.frameCount > 1 ? 'Use Render · single frame' : 'Use Render'}</button>
    {job.frameCount > 1 && <JobSequence layer={layer} job={job} jobs={jobs} hash={hash} disabled={disabled} apply={sequence} />}
  </li>
}

interface Props {
  host: QuickRenderHost
  layer: Layer
  jobs: DesktopRenderJob[]
  submitted?: string
  disabled?: boolean
  commit(layer: Layer): void
}

/** A completed job may switch this box exactly once. Old native jobs and
 * portable image copies remain explicit choices. Never reapply on Undo, panel
 * remount or document replacement. The active decode is scoped to one layer. */
export function ModelBoxOutputs({ host, layer, jobs, submitted, disabled, commit }: Props) {
  const source = host.getScene()
  const hash = useMemo(() => modelBoxSourceHash(source, layer), [source, layer])
  const [project, owner] = host.scope
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress,setProgress] = useState('')
  const [missingUrl, setMissingUrl] = useState<string>()
  const [page, setPage] = useState(0)
  const operation = useRef<AbortController>()
  const handled = useRef<string>()
  const complete = jobs.filter(job => job.state === 'completed' && job.completed > 0)
  const fresh = complete.find(job => job.id === submitted)
  const view = layer.model3d?.boxView
  const active = view?.kind === 'image' ? source.assets.find(asset => asset.id === view.assetId) : undefined
  const record = active?.metadata?.modelRender
  const original = complete.find(job => job.id === record?.jobId)
  const missing = !!record && (!active?.url || active.url === missingUrl)
  const portable = source.assets.filter(asset => asset.type === 'image' && asset.metadata?.modelRender?.ownerId === layer.id
    && !complete.some(job => job.id === asset.metadata?.modelRender?.jobId))
  const stored = source.assets.filter(asset=>asset.type==='modelRenderSequence' &&
    asset.metadata?.modelSequence?.ownerId===layer.id && !complete.some(job=>job.id===asset.metadata?.modelSequence?.jobId))
  const saved = [...portable,...stored]
  const count = complete.length + saved.length
  const current = Math.min(page, Math.max(0, Math.ceil(count / pageSize) - 1))
  const start = current * pageSize
  const blocked = disabled || busy

  useEffect(() => {
    setError('')
    setBusy(false)
    setPage(0)
    setProgress('')
    return () => { operation.current?.abort(); operation.current = undefined }
  }, [host.document, project, owner])

  /** Abort late image decoding on unmount and keep errors recoverable. */
  const apply = async (job: DesktopRenderJob, index: number, automatic: boolean, reconnectId?: string) => {
    const api = desktopRender()
    if (!api || disabled || operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    setError('')
    try {
      await applyModelBoxOutput(host, layer, job, index, automatic, api, controller.signal, reconnectId)
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Cannot use this frame.')
    } finally {
      if (operation.current === controller) { operation.current = undefined; setBusy(false) }
    }
  }

  /** A sequence is always an explicit choice. Cancellation and navigation
   * discard uncommitted frames, preserving the prior picture and its history. */
  const useJob = async (job:DesktopRenderJob,mask?:SequenceMask) => {
    const api=desktopRender()
    if (!api || blocked || operation.current) return
    const controller=new AbortController()
    operation.current=controller
    setProgress('Checking sequence…')
    setBusy(true)
    setError('')
    try {
      await applyModelBoxSequence(host,layer,job,mask,api,controller.signal,
        (done,total)=>{ if(operation.current===controller) setProgress('Checking frames · '+done+' / '+total) })
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error?reason.message:'Cannot bind sequence.')
    } finally {
      if (operation.current===controller) { operation.current=undefined; setProgress(''); setBusy(false) }
    }
  }

  useEffect(() => {
    if (!fresh || fresh.frameCount!==1 || fresh.id === handled.current || blocked) return
    handled.current = fresh.id
    void apply(fresh, 0, true)
  }, [fresh, blocked])

  /** Restore a camera when it still exists. Missing cameras fall back to
   * free inspection without mutating the 3D source or discarding the image. */
  const choose = (asset?: Asset, camera?:string) => {
    const id = camera ?? active?.metadata?.modelRender?.cameraId
    const canView = id && layer.model3d?.sceneObjects?.objects.some(item => item.id === id && item.kind === 'camera' && item.renderable !== false)
    try {
      commit(selectModelBoxPicture(layer, asset ? { kind: 'image', assetId: asset.id }
        : canView ? { kind: 'scene-camera', cameraId: id } : { kind: 'box-camera' }, source.assets))
      setError('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Cannot change the picture.') }
  }

  return <section aria-label="3D Render Outputs" className="grid min-w-0 gap-2 border-t border-slate-700 pt-3">
    <h4 className="flex justify-between gap-2 font-semibold">Outputs <span>{count}</span></h4>
    {(view?.kind === 'image' || view?.kind === 'video') && <>
      {active && record && <div aria-label="Current rendered frame" className="flex flex-wrap items-center gap-2">
        {!missing && <img className="h-16 w-24 rounded bg-slate-950 object-contain" src={active.url} alt="Current 3D render"
          onError={() => setMissingUrl(active.url)} />}
        <OutputInfo output={record} hash={hash} width={active.width} height={active.height} />
      </div>}
      {view.kind === 'image' && (!active || missing) && <p role="alert">Image unavailable. Choose a render or reconnect an image above.</p>}
      {active && missing && original && record && <button type="button" disabled={blocked} className={button}
        onClick={() => void apply(original, record.index, false, active.id)}>Reconnect render</button>}
      <button type="button" disabled={blocked} className={button} onClick={() => choose()}>Live Preview</button>
    </>}
    {view?.kind==='sequence' && <fieldset disabled={blocked} className="min-w-0">
      <ActiveSequence layer={layer} view={view} assets={source.assets} hash={hash} timeMs={host.timeMs}
        live={camera=>choose(undefined,camera)} />
    </fieldset>}
    {busy && <span role="status">{progress || 'Loading frame…'}</span>}
    {progress && <button className={button} type="button" onClick={()=>operation.current?.abort()}>Cancel sequence</button>}
    {error && <span role="alert" className="break-words text-amber-200">{error}</span>}
    {count ? <ul>
      {complete.slice(start, start + pageSize).map(job => <OutputRow key={job.id} job={job} scope={host.scope} hash={hash}
        disabled={blocked} apply={index => void apply(job, index, false)} layer={layer} jobs={complete}
        sequence={mask=>void useJob(job,mask)} />)}
      {saved.slice(Math.max(0, start - complete.length), Math.max(0, start + pageSize - complete.length)).map(asset =>
        asset.type==='modelRenderSequence' ? <StoredSequence key={asset.id} asset={asset} assets={source.assets}
          layer={layer} hash={hash} disabled={blocked} commit={commit} /> :
        <li key={asset.id} className="grid gap-2 border-b border-slate-700 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <img src={asset.url} className="h-12 w-20 rounded bg-slate-950 object-contain" alt="Project render" />
            <OutputInfo output={asset.metadata!.modelRender!} hash={hash} width={asset.width} height={asset.height} />
          </div>
          <button type="button" disabled={blocked} className={button} onClick={() => choose(asset)}>Use Render</button>
        </li>)}
    </ul> : <p className="text-slate-400">No rendered frames yet.</p>}
    {count > pageSize && <div className="flex flex-wrap items-center justify-between gap-1">
      <button type="button" disabled={!current} className={button} onClick={() => setPage(current - 1)}>Previous</button>
      <span>{current + 1} / {Math.ceil(count / pageSize)}</span>
      <button type="button" disabled={start + pageSize >= count} className={button} onClick={() => setPage(current + 1)}>Next</button>
    </div>}
  </section>
}
