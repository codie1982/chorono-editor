'use client'

import { useEffect, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { desktopRender, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'
import { ImageEditorWorkspace } from '@/components/imageEditor/ImageEditorWorkspace'
import { editImageDocument, imageId, newImageDocument, type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import type { Asset } from '@/lib/types'
import { coveragePreview } from '@/lib/model3d/render/coveragePreview'
import { isDataPass, deliveredPasses, passNames, type RenderPass } from '@/lib/model3d/render/renderPasses'
import { modelRenderShotFrame } from '@/lib/model3d/render/modelRenderSequence'
import { useRenderFrame } from './useRenderFrame'
import styles from './ModelRenderWorkspace.module.css'

/** Display alpha as opaque grayscale without changing the source PNG. */
async function renderAlpha(source: string): Promise<string> {
  return (await coveragePreview(source)).toDataURL('image/png')
}

/** Copy a verified output into editable image layers. Beauty retains its own
 * alpha. The alpha visualization is a separate, initially hidden layer. */
async function renderImageDocument(source: string, alpha: string | undefined, job: DesktopRenderJob, selected: RenderPass[]): Promise<ImageDocumentSnapshot> {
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
  const channels = selected.map(pass => ({ name: passNames[pass], url: pass === 'beauty' ? url : alpha! }))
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
export function ModelRenderResultDialog({ scope, jobId, firstFrame = 0, firstPass = 'beauty', editor, onClose }: {
  scope: RenderScope
  jobId: string
  firstFrame?: number
  firstPass?: RenderPass
  editor?: EditorStateReturn
  onClose(): void
}) {
  const [projectKey, sceneId] = scope
  const dialog = useRef<HTMLDialogElement>(null)
  const [job, setJob] = useState<DesktopRenderJob>()
  const [index, setIndex] = useState(firstFrame)
  const [channel, setChannel] = useState<RenderPass>(firstPass)
  const [selected, setSelected] = useState<RenderPass[]>([])
  const [alpha, setAlpha] = useState<{ source: string; url: string }>()
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [draft, setDraft] = useState<ImageDocumentSnapshot>()
  const channels = job ? deliveredPasses(job) : []
  const plane = isDataPass(channel) ? channel : undefined
  const frame = useRenderFrame(scope, job?.id, index, plane)
  const [sample, setSample] = useState<{ url: string; text: string }>()
  const source = frame?.url
  const alphaUrl = alpha && alpha.source === source ? alpha.url : undefined
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let active = true
    void desktopRender()!.list(projectKey, sceneId).then(jobs => {
      if (!active) return
      const item = jobs.find(job => job.id === jobId && job.state === 'completed')
      if (item && deliveredPasses(item).includes(firstPass)) {
        setJob(item)
        setSelected(deliveredPasses(item).filter(pass => !isDataPass(pass)))
      }
      else setError('This render output is unavailable.')
    }).catch(error => { if (active) setError(error.message) })
    return () => { active = false }
  }, [jobId, projectKey, sceneId, firstPass])
  useEffect(() => {
    if (isDataPass(channel) || channel === 'beauty' || !source || alphaUrl) return
    let active = true
    void renderAlpha(source).then(url => { if (active) setAlpha({ source, url }) })
      .catch(error => { if (active) setError(error.message) })
    return () => { active = false }
  }, [channel, source, alphaUrl])
  const shot = modelRenderShotFrame(job?.shots, index)
  const url = plane || channel === 'beauty' ? source : alphaUrl

  /** Read an original data pixel, never a value from the color preview. */
  const inspect = async (event: React.MouseEvent<HTMLImageElement>) => {
    if (!job || !plane || !url) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = Math.floor((event.clientX - rect.left) * job.settings.width / rect.width)
    const y = Math.floor((event.clientY - rect.top) * job.settings.height / rect.height)
    try {
      const result = await desktopRender()!.sample(...scope, job.id, index, plane, x, y)
      setSample({ url, text: [x + ', ' + y, String(result.value), result.unit, result.identity?.join(' / ')].filter(Boolean).join(' · ') })
    } catch (error) { setSample({ url, text: (error as Error).message }) }
  }

  /** Freeze the selected frame and offer its channels as a new document. */
  const send = async () => {
    if (!editor || !job || !source || sending || plane) return
    setSending(true)
    try { setDraft(await renderImageDocument(source, selected.some(pass => pass !== 'beauty') ? alphaUrl ?? await renderAlpha(source) : undefined, job, selected)) }
    catch (error) { setError((error as Error).message) }
    finally { setSending(false) }
  }
  return <dialog ref={dialog} className={styles.resultDialog} aria-label="Render output" onCancel={event => { event.preventDefault(); onClose() }}>
    {draft ? <ImageEditorWorkspace initial={draft} editor={editor} assetWorkspace onClose={onClose} /> : <>
      <header className={styles.previewBar}>
        <strong>{job?.name ?? 'Render output'}</strong>
        <div className={styles.actions} role="group" aria-label="Render channels">
          {channels.map(pass => <button key={pass} className={styles.button} type="button" aria-pressed={channel === pass}
            onClick={() => setChannel(pass)}>{passNames[pass]}</button>)}
        </div>
        {editor && !plane && channels.length > 1 && channels.filter(pass => !isDataPass(pass)).map(pass => <label key={pass} className={styles.check}>
          <input type="checkbox" disabled={sending} checked={selected.includes(pass)} onChange={event => setSelected(
            channels.filter(item => !isDataPass(item)).filter(item => item === pass ? event.target.checked : selected.includes(item)))} />
          Add {passNames[pass]}
        </label>)}
        {editor && !plane && <button type="button" className={styles.button} disabled={!source || sending || !selected.length} onClick={() => void send()}>Send to Image Editor</button>}
        <button type="button" className={styles.button} onClick={onClose}>Close</button>
      </header>
      <div className={styles.stage}>
        {url ? <img src={url} onClick={inspect} alt={`Render channel ${passNames[channel]}`} style={{ width: `min(100cqw, ${100 * job!.settings.width / job!.settings.height}cqh)`, height: 'auto' }} />
          : <p role={error || frame?.error ? 'alert' : 'status'}>{error || frame?.error || 'Loading frame…'}</p>}
      </div>
      {job && <div className={styles.previewBar}>
        <span>{job.settings.width} × {job.settings.height}</span>
        {plane && <output>{sample && sample.url === url ? sample.text : 'Data preview · Click to inspect a raw pixel'}</output>}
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
