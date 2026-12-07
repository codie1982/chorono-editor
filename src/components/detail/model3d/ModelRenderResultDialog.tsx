'use client'

import { useEffect, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { desktopRender, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'
import { ImageEditorWorkspace } from '@/components/imageEditor/ImageEditorWorkspace'
import { editImageDocument, imageId, newImageDocument, type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import type { Asset } from '@/lib/types'
import { modelRenderShotFrame } from '@/lib/model3d/render/modelRenderSequence'
import { useRenderFrame } from './useRenderFrame'
import styles from './ModelRenderWorkspace.module.css'

/** Display alpha as opaque grayscale without changing the source PNG. */
async function renderAlpha(source: string): Promise<string> {
  const image = new Image()
  image.src = source
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let index = 0; index < pixels.data.length; index += 4) {
    const alpha = pixels.data[index + 3]
    pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = alpha
    pixels.data[index + 3] = 255
  }
  context.putImageData(pixels, 0, 0)
  return canvas.toDataURL('image/png')
}

/** Copy a verified output into editable image layers. Beauty retains its own
 * alpha. The alpha visualization is a separate, initially hidden layer. */
async function renderImageDocument(source: string, alpha: string | undefined, job: DesktopRenderJob): Promise<ImageDocumentSnapshot> {
  const { width, height } = job.settings
  let document = newImageDocument(width, height, job.name || 'Rendered frame')
  const assets: Asset[] = []
  const reader = new FileReader()
  const blob = await (await fetch(source)).blob()
  const url = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  const channels = alpha ? [{ name: 'Beauty', url }, { name: 'Alpha', url: alpha }] : [{ name: 'Beauty', url }]
  for (let index = 0; index < channels.length; index++) {
    const channel = channels[index]
    if (index) document = editImageDocument(document, { kind: 'addLayer', name: channel.name })
    const layer = document.layers.at(-1)!
    const asset = { id: imageId(), type: 'image' as const, name: channel.name, url: channel.url, width, height }
    assets.push(asset)
    document = editImageDocument(document, { kind: 'operation', id: layer.id, frame: document.frames[0],
      mask: false, operation: { kind: 'image', id: imageId(), assetId: asset.id, width, height } })
    document = editImageDocument(document, { kind: 'patchLayer', id: layer.id, patch: { name: channel.name, visible: index === 0 } })
  }
  return { document, assets }
}

/** Inspect a saved output in one window. No source changes occur until the
 * optional Image Editor draft is explicitly saved. */
export function ModelRenderResultDialog({ scope, jobId, firstFrame = 0, editor, onClose }: {
  scope: RenderScope
  jobId: string
  firstFrame?: number
  editor?: EditorStateReturn
  onClose(): void
}) {
  const [projectKey, sceneId] = scope
  const dialog = useRef<HTMLDialogElement>(null)
  const [job, setJob] = useState<DesktopRenderJob>()
  const [index, setIndex] = useState(firstFrame)
  const [channel, setChannel] = useState<'Beauty' | 'Alpha'>('Beauty')
  const [alpha, setAlpha] = useState<{ source: string; url: string }>()
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [draft, setDraft] = useState<ImageDocumentSnapshot>()
  const hasAlpha = job?.settings.renderer === 'cpu-embree'
  const frame = useRenderFrame(scope, job?.id, index)
  const source = frame?.url
  const alphaUrl = alpha && alpha.source === source ? alpha.url : undefined
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let active = true
    void desktopRender()!.list(projectKey, sceneId).then(jobs => {
      if (!active) return
      const item = jobs.find(job => job.id === jobId && job.state === 'completed')
      if (item) setJob(item)
      else setError('This render output is unavailable.')
    }).catch(error => { if (active) setError(error.message) })
    return () => { active = false }
  }, [jobId, projectKey, sceneId])
  useEffect(() => {
    if (channel !== 'Alpha' || !source) return
    let active = true
    void renderAlpha(source).then(url => { if (active) setAlpha({ source, url }) })
      .catch(error => { if (active) setError(error.message) })
    return () => { active = false }
  }, [channel, source])
  const shot = modelRenderShotFrame(job?.shots, index)
  const url = channel === 'Beauty' ? source : alphaUrl

  /** Freeze the selected frame and offer its channels as a new document. */
  const send = async () => {
    if (!editor || !job || !source || sending) return
    setSending(true)
    try { setDraft(await renderImageDocument(source, hasAlpha ? alphaUrl ?? await renderAlpha(source) : undefined, job)) }
    catch (error) { setError((error as Error).message) }
    finally { setSending(false) }
  }
  return <dialog ref={dialog} className={styles.resultDialog} aria-label="Render output" onCancel={event => { event.preventDefault(); onClose() }}>
    {draft ? <ImageEditorWorkspace initial={draft} editor={editor} assetWorkspace onClose={onClose} /> : <>
      <header className={styles.previewBar}>
        <strong>{job?.name ?? 'Render output'}</strong>
        <div className={styles.actions} role="group" aria-label="Render channels">
          <button className={styles.button} type="button" aria-pressed={channel === 'Beauty'} onClick={() => setChannel('Beauty')}>Beauty</button>
          {hasAlpha && <button className={styles.button} type="button" aria-pressed={channel === 'Alpha'} onClick={() => setChannel('Alpha')}>Alpha</button>}
        </div>
        {editor && <button type="button" className={styles.button} disabled={!source || sending} onClick={() => void send()}>Send to Image Editor</button>}
        <button type="button" className={styles.button} onClick={onClose}>Close</button>
      </header>
      <div className={styles.stage}>
        {url ? <img src={url} alt={`Render channel ${channel}`} style={{ width: `min(100cqw, ${100 * job!.settings.width / job!.settings.height}cqh)`, height: 'auto' }} />
          : <p role={error || frame?.error ? 'alert' : 'status'}>{error || frame?.error || 'Loading frame…'}</p>}
      </div>
      {job && <div className={styles.previewBar}>
        <span>{job.settings.width} × {job.settings.height}</span>
        {shot && <span>{shot.cameraName} · Source frame {shot.sourceFrame}</span>}
        <label className={styles.scrubber}>Frame
          <input type="range" min={1} max={job.frameCount} value={index + 1} disabled={job.frameCount === 1 || sending}
            onChange={event => { setError(''); setIndex(Number(event.target.value) - 1) }} />
          <output>{index + 1}/{job.frameCount}</output>
        </label>
        {error && url && <p role="alert">{error}</p>}
      </div>}
    </>}
  </dialog>
}
