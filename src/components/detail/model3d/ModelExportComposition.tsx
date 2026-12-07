'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { desktopRender, type CompositeDeliveryFormat, type DesktopRenderJob } from '@/components/desktop/desktopRender'
import {
  MAX_COMPOSITION_FRAMES, defaultStillHold, renderClipLength, renderCompositionFrame, renderCompositionLength, validateRenderComposition,
  type RenderComposition, type RenderCompositionClip,
} from '@/lib/model3d/render/renderComposition'
import { ModelNumber } from './ModelNumber'
import { ModelOutputExport, type ModelOutputSelection } from './ModelOutputExport'
import { ModelCompositionTimeline } from './ModelCompositionTimeline'
import { ModelRenderOutputLibrary } from './ModelRenderOutputLibrary'
import { compositionPng, drawRenderComposition } from './drawRenderComposition'
import { useRenderFrame } from './useRenderFrame'
import styles from './ModelExportComposition.module.css'
import render from './ModelRenderWorkspace.module.css'

const emptyComposition: RenderComposition = { version: 1, fps: 30, layers: [
  { id: 'object', name: 'Object', visible: true, clips: [] },
  { id: 'base', name: 'Base', visible: true, clips: [] },
] }
const describe = (failure: unknown) => failure instanceof Error ? failure.message : String(failure)
const jobLabel = (job: DesktopRenderJob) => job.target?.mode === 'only' ? job.target.name : job.target?.mode === 'exclude'
  ? `Scene without ${job.target.name}` : 'Scene render'
interface ExportOperation { controller: AbortController; token?: string }

/** Edit a small project-local composition of completed jobs. The preview and
 * export sample the same clip ranges and draw the same alpha-ordered pixels. */
export function ModelExportComposition({ output, onRerender }: { output: ModelOutputSelection; onRerender(job: DesktopRenderJob): void }) {
  const [project, scene] = output.scope
  const [composition, setComposition] = useState(emptyComposition)
  const [initialized, initialize] = useState(false)
  const [selectedLayer, selectLayer] = useState('base')
  const [selectedClip, selectClip] = useState<string>()
  const [frame, setFrame] = useState(0)
  const [playing, play] = useState(false)
  const [size, setSize] = useState<{ width: number; height: number }>()
  const [format, setFormat] = useState<CompositeDeliveryFormat>('mp4')
  const [name, setName] = useState('Render composition')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [previewError, setPreviewError] = useState('')
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<RenderComposition[]>([])
  const [future, setFuture] = useState<RenderComposition[]>([])
  const canvas = useRef<HTMLCanvasElement>(null)
  const saveQueue = useRef<Promise<void>>(Promise.resolve())
  const operation = useRef<ExportOperation>()
  const sources = useMemo(() => new Map(output.completed.map(job => [job.id, job])), [output.completed])
  const duration = renderCompositionLength(composition, sources)
  const currentFrame = Math.min(frame, Math.max(0, duration - 1))
  const firstSource = composition.layers.slice().reverse().flatMap(layer => layer.clips).map(clip => sources.get(clip.jobId)).find(Boolean)
  const width = size?.width ?? firstSource?.settings.width ?? output.job?.settings.width ?? 1080
  const height = size?.height ?? firstSource?.settings.height ?? output.job?.settings.height ?? 1080
  const currentLayer = composition.layers.find(layer => layer.id === selectedLayer)
  const currentClip = currentLayer?.clips.find(clip => clip.id === selectedClip)
  const currentSource = currentClip && sources.get(currentClip.jobId)
  const read = (id: string, i: number) => desktopRender()!.frame(project, scene, id, i)

  useEffect(() => {
    let active = true
    desktopRender()!.getComposition(project, scene).then(result => {
      if (!active) return
      const value = result ?? emptyComposition
      setComposition(value)
      selectLayer(value.layers.at(-1)?.id ?? '')
      initialize(true)
    }).catch(failure => { if (active) setError(describe(failure)) })
    return () => { active = false }
  }, [project, scene])

  useEffect(() => () => {
    const current = operation.current
    current?.controller.abort()
    if (current?.token) void desktopRender()?.cancelExport(current.token).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!duration || !canvas.current) return
    const target = canvas.current
    const controller = new AbortController()
    const scratch = document.createElement('canvas')
    scratch.width = target.width
    scratch.height = target.height
    let timer: ReturnType<typeof setTimeout> | undefined
    Promise.resolve().then(() => drawRenderComposition(scratch, renderCompositionFrame(composition, sources, currentFrame),
      (id, i) => desktopRender()!.frame(project, scene, id, i), controller.signal)).then(() => {
      if (controller.signal.aborted) return
      const context = target.getContext('2d')
      context?.clearRect(0, 0, target.width, target.height)
      context?.drawImage(scratch, 0, 0)
      setPreviewError('')
      if (playing) timer = setTimeout(() => {
        if (currentFrame >= duration - 1) play(false)
        else setFrame(currentFrame + 1)
      }, 1000 / composition.fps)
    }).catch(failure => {
      if (!controller.signal.aborted) { setPreviewError(describe(failure)); play(false) }
    })
    return () => { controller.abort(); clearTimeout(timer) }
  }, [project, scene, composition, sources, duration, currentFrame, playing, width, height])

  /** Publish a local update and persist snapshots in order. Failed saves leave
   * the current edit usable, with the failure visible in the Output panel. */
  const publish = (next: RenderComposition) => {
    setComposition(next)
    setError('')
    saveQueue.current = saveQueue.current.then(() => desktopRender()!.setComposition(project, scene, next))
      .catch(failure => setError(describe(failure)))
  }
  const edit = (next: RenderComposition) => {
    try { validateRenderComposition(next, sources) }
    catch (failure) { setError(describe(failure)); return false }
    setHistory([...history.slice(-29), composition])
    setFuture([])
    publish(next)
    return true
  }
  const moveLayer = (id: string, direction: number) => {
    const layers = [...composition.layers]
    const before = layers.findIndex(layer => layer.id === id), after = before + direction
    if (before < 0 || after < 0 || after >= layers.length) return
    const [layer] = layers.splice(before, 1)
    layers.splice(after, 0, layer)
    edit({ ...composition, layers })
  }
  const placeOutput = (jobId: string, layerId?: string, start?: number) => {
    const source = sources.get(jobId)
    if (!source) return
    const lane = composition.layers.find(layer => layer.id === layerId)
      ?? composition.layers.find(layer => layer.id === (source.target?.mode === 'only' ? 'object' : 'base'))
      ?? composition.layers.at(-1)
    if (!lane) return
    const tail = Math.max(0, ...lane.clips.map(clip => clip.start + renderClipLength(clip, sources.get(clip.jobId), composition.fps)))
    const clip = { id: crypto.randomUUID(), jobId, start: start ?? tail, inFrame: 0, outFrame: source.frameCount,
      hold: source.frameCount === 1 ? defaultStillHold(composition.fps) : 1 }
    if (edit({ ...composition, layers: composition.layers.map(layer => layer.id === lane.id ? { ...layer, clips: [...layer.clips, clip] } : layer) })) {
      selectLayer(lane.id); selectClip(clip.id); setFrame(clip.start)
    }
  }
  const moveClip = (id: string, layerId: string, start: number) => {
    const clip = composition.layers.flatMap(layer => layer.clips).find(item => item.id === id)
    if (!clip) return
    const layers = composition.layers.map(layer => ({ ...layer, clips: [...layer.clips.filter(item => item.id !== id),
      ...(layer.id === layerId ? [{ ...clip, start }] : [])] }))
    if (edit({ ...composition, layers })) { selectLayer(layerId); selectClip(id); setFrame(start) }
  }
  const changeClip = (changes: Partial<RenderCompositionClip> | null) => {
    if (!currentClip || !currentLayer) return
    const clips = currentLayer.clips.flatMap(clip => clip.id !== currentClip.id ? [clip] : changes ? [{ ...clip, ...changes }] : [])
    if (edit({ ...composition, layers: composition.layers.map(layer => layer.id === currentLayer.id ? { ...layer, clips } : layer) }) && !changes) selectClip(undefined)
  }
  const alignToBase = () => {
    if (!currentSource || !currentClip || !currentLayer) return
    const base = composition.layers.slice(composition.layers.indexOf(currentLayer) + 1).reverse().flatMap(layer => layer.clips)
      .find(clip => sources.get(clip.jobId)?.cameraId === currentSource.cameraId)
    const baseSource = base && sources.get(base.jobId)
    if (!base || !baseSource || !currentSource.cameraId || currentSource.settings.width !== baseSource.settings.width ||
      currentSource.settings.height !== baseSource.settings.height) {
      setError('Choose a base clip rendered with the same camera and frame size.')
      return
    }
    const baseTime = baseSource.startMs + base.inFrame * 1000 / baseSource.fps
    const objectTime = currentSource.startMs + currentClip.inFrame * 1000 / currentSource.fps
    const start = base.start + Math.round((objectTime - baseTime) * composition.fps / 1000)
    if (start < 0) { setError('Trim the model clip to the base render start.'); return }
    changeClip({ start, ...(currentSource.frameCount === 1 ? { hold: Math.max(1,
      base.start + renderClipLength(base, baseSource, composition.fps) - start) } : {}) })
  }

  /** Stage each verified composited frame and publish one output atomically. */
  const deliver = async () => {
    if (operation.current || !duration) return
    const api = desktopRender()!
    const session: ExportOperation = { controller: new AbortController() }
    const signal = session.controller.signal
    operation.current = session
    setBusy(true); play(false); setError(''); setStatus('Choose output location…')
    try {
      validateRenderComposition(composition, sources)
      const frameCount = format === 'png' ? 1 : duration
      const token = await api.beginComposite({ width, height, fps: composition.fps, frameCount, format, name })
      if (!token) { setStatus(''); return }
      session.token = token
      const staging = document.createElement('canvas')
      staging.width = width; staging.height = height
      for (let index = 0; index < frameCount; index++) {
        signal.throwIfAborted()
        setStatus(`Preparing frame ${index + 1} of ${frameCount}…`)
        await drawRenderComposition(staging, renderCompositionFrame(composition, sources, format === 'png' ? currentFrame : index), read, signal,
          format === 'mp4' || format === 'webm')
        const png = await compositionPng(staging)
        signal.throwIfAborted()
        await api.putComposite(token, index, png)
      }
      setStatus('Writing output…')
      const result = await api.finishComposite(token)
      session.token = undefined
      setStatus(`Saved ${result.name}.`)
    } catch (failure) {
      setStatus(signal.aborted ? 'Export cancelled.' : '')
      if (!signal.aborted) setError(describe(failure))
    } finally {
      if (session.token) await api.cancelExport(session.token).catch(() => undefined)
      operation.current = undefined
      setBusy(false)
    }
  }
  const cancel = () => {
    const current = operation.current
    current?.controller.abort()
    if (current?.token) void desktopRender()!.cancelExport(current.token).catch(failure => setError(describe(failure)))
  }
  const oddDimensions = format === 'mp4' && (width % 2 !== 0 || height % 2 !== 0)
  const disabled = !initialized || busy
  const emptyFrame = useRenderFrame(output.scope, duration ? undefined : output.job?.id, Math.max(0, output.frame - 1))

  return <section aria-label="Render export composition" className={styles.workspace}>
    <ModelRenderOutputLibrary output={output} disabled={disabled} label={jobLabel} onAdd={placeOutput} onRerender={onRerender} />
    <section className={styles.viewer} aria-label="Composition preview">
      <div className={styles.canvas}>
        {duration ? <canvas ref={canvas} width={width} height={height} aria-label="Composited render frame" role="img" />
          : emptyFrame?.url ? <img src={emptyFrame.url} alt="Selected render" /> : null}
      </div>
      {previewError && <p role="alert" className={render.warning}>{previewError}</p>}
      <div className={styles.transport}>
        <button type="button" className={render.button} disabled={duration < 2 || busy}
          onClick={() => { if (currentFrame === duration - 1 && !playing) setFrame(0); play(!playing) }}>{playing ? 'Pause' : 'Play'}</button>
        <input aria-label="Composition playhead" type="range" min={0} max={Math.max(0, duration - 1)} value={currentFrame}
          disabled={duration < 2} onChange={event => { play(false); setFrame(Number(event.target.value)) }} />
        <span>{duration ? `${currentFrame + 1} / ${duration} frames` : 'Preview'}</span>
      </div>
    </section>
    <aside className={`${styles.settings} ${render.panel}`} aria-label="Output settings">
      <h2>Output</h2>
      {!duration ? <ModelOutputExport output={output} /> : <>
        <fieldset className={render.scroll} disabled={disabled}>
          {currentClip && currentSource && <section className={render.group} aria-label="Clip settings">
            <h3 className={render.groupTitle}>{jobLabel(currentSource)}</h3>
            <div className={render.fields}>
              <ModelNumber label="Timeline start" value={currentClip.start} min={0} max={MAX_COMPOSITION_FRAMES - 1} step={1} integer onChange={start => changeClip({ start })} />
              {currentSource.frameCount === 1 ? <ModelNumber label="Still duration (frames)" value={currentClip.hold}
                min={1} max={MAX_COMPOSITION_FRAMES} step={1} integer onChange={hold => changeClip({ hold })} /> : <div className={render.pair}>
                <ModelNumber layout="column" label="First source frame" value={currentClip.inFrame + 1} min={1} max={currentClip.outFrame} step={1} integer
                  onChange={first => changeClip({ inFrame: first - 1 })} />
                <ModelNumber layout="column" label="Last source frame" value={currentClip.outFrame} min={currentClip.inFrame + 1} max={currentSource.frameCount} step={1} integer
                  onChange={outFrame => changeClip({ outFrame })} />
              </div>}
              <label className={render.field}>Layer<select value={currentLayer?.id} onChange={event => moveClip(currentClip.id, event.target.value, currentClip.start)}>
                {composition.layers.map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
              </select></label>
              <div className={render.actions}>
                {currentSource.target?.mode === 'only' && <button type="button" className={render.button} onClick={alignToBase}>Align to base</button>}
                <button type="button" className={render.button} onClick={() => changeClip(null)}>Remove clip</button>
              </div>
            </div>
          </section>}
          <section className={render.group} aria-label="Delivery">
            <h3 className={render.groupTitle}>Delivery</h3>
            <div className={render.fields}>
              <label className={render.field}>File name<input value={name} maxLength={160} onChange={event => setName(event.target.value)} /></label>
              <label className={render.field}>Composition format<select value={format} onChange={event => setFormat(event.target.value as CompositeDeliveryFormat)}>
                <option value="mp4">MP4 / H.264</option><option value="webm">WebM / VP9</option>
                <option value="sequence">PNG sequence · ZIP</option><option value="png">Current frame · PNG</option>
              </select></label>
              <div className={render.pair}>
                <ModelNumber layout="column" label="Width (px)" value={width} min={32} max={2048} step={1} integer onChange={value => setSize({ width: value, height })} />
                <ModelNumber layout="column" label="Height (px)" value={height} min={32} max={2048} step={1} integer onChange={value => setSize({ width, height: value })} />
              </div>
              <ModelNumber label="Composition FPS" value={composition.fps} min={1} max={120} step={1} integer resetValue={30}
                onChange={fps => edit({ ...composition, fps })} />
              {oddDimensions && <p className={render.warning}>MP4 requires an even width and height.</p>}
            </div>
          </section>
        </fieldset>
        <div className={render.footer}>
          {status && <p role="status" className={render.hint}>{status}</p>}
          <button type="button" className={render.primary} disabled={disabled || !!oddDimensions} onClick={() => void deliver()}>Export composition…</button>
          {busy && <button type="button" className={render.button} onClick={cancel}>Cancel export</button>}
        </div>
      </>}
      {(error || output.error) && <p role="alert" className={render.queueError}>{error || output.error}</p>}
    </aside>
    <div className={styles.timelineArea}>
      <div className={styles.editControls}>
        <button type="button" className={render.button} disabled={disabled || !history.length} onClick={() => {
          setFuture([composition, ...future]); publish(history.at(-1)!); setHistory(history.slice(0, -1))
        }}>Undo timeline</button>
        <button type="button" className={render.button} disabled={disabled || !future.length} onClick={() => {
          setHistory([...history, composition]); publish(future[0]); setFuture(future.slice(1))
        }}>Redo timeline</button>
      </div>
      <ModelCompositionTimeline composition={composition} sources={sources} duration={duration} frame={currentFrame}
        selectedLayer={selectedLayer} selectedClip={selectedClip} label={jobLabel} disabled={disabled}
        onSeek={next => { play(false); setFrame(next) }} onSelectLayer={layer => { selectLayer(layer); selectClip(undefined) }}
        onSelectClip={(layer, clip) => { selectLayer(layer); selectClip(clip) }}
        onLayer={() => {
          const id = crypto.randomUUID()
          if (edit({ ...composition, layers: [{ id, name: `Layer ${composition.layers.length + 1}`, visible: true, clips: [] }, ...composition.layers] }))
            { selectLayer(id); selectClip(undefined) }
        }}
        onToggle={id => edit({ ...composition, layers: composition.layers.map(layer => layer.id === id ? { ...layer, visible: !layer.visible } : layer) })}
        onMoveLayer={moveLayer} onDropOutput={placeOutput} onMoveClip={moveClip}
        onResizeStill={(id, layerId, start, hold) => {
          const layers = composition.layers.map(layer => layer.id !== layerId ? layer : {
            ...layer, clips: layer.clips.map(clip => clip.id === id ? { ...clip, start, hold } : clip),
          })
          if (edit({ ...composition, layers })) { selectLayer(layerId); selectClip(id) }
        }} />
    </div>
  </section>
}
