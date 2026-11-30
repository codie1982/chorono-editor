'use client'

import { useEffect, useState } from 'react'
import { desktopRender, type RenderDeliveryFormat, type RenderScope } from '@/components/desktop/desktopRender'
import { ModelNumber } from './ModelNumber'
import { useRenderOutputs } from './useRenderOutputs'
import styles from './ModelTaskWorkspace.module.css'

const formats: ReadonlyArray<[RenderDeliveryFormat, string]> = [
  ['png', 'Image · PNG'], ['jpeg', 'Image · JPEG'], ['webp', 'Image · WebP'], ['raw', 'RAW · RGBA32F'],
  ['sequence', 'PNG sequence · ZIP'], ['mp4', 'Video · MP4 / H.264'], ['webm', 'Video · WebM / VP9'],
]

/** Deliver a selected completed render and frame using retained pixels. */
export function ModelOutputExport({ scope }: { scope: RenderScope }) {
  const [project, scene] = scope
  const { jobs, error } = useRenderOutputs(scope)
  const completed = jobs.filter(job => job.state === 'completed')
  const [selection, setSelection] = useState('')
  const [format, setFormat] = useState<RenderDeliveryFormat>('png')
  const [frame, setFrame] = useState(1)
  const [url, setUrl] = useState<string>()
  const [status, setStatus] = useState('')
  const [previewError, setPreviewError] = useState('')
  const [busy, setBusy] = useState(false)
  const job = completed.find(item => item.id === selection) ?? completed[0]
  const id = job?.id
  const index = Math.min(frame, job?.frameCount ?? 1) - 1
  const target = format === 'raw' && !job?.raw ? 'png' : format
  const usesFrame = target !== 'mp4' && target !== 'webm' && target !== 'sequence'
  useEffect(() => {
    setUrl(undefined)
    setPreviewError('')
    if (!id) return
    let disposed = false, previewUrl: string | undefined
    void desktopRender()!.frame(project, scene, id, index).then(bytes => {
      if (disposed) return
      previewUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
      setUrl(previewUrl)
    }).catch(error => { if (!disposed) setPreviewError(error.message) })
    return () => { disposed = true; if (previewUrl) URL.revokeObjectURL(previewUrl) }
  }, [project, scene, id, index])

  const save = async () => {
    if (!id || busy) return
    setBusy(true); setStatus('')
    try {
      const result = await desktopRender()!.exportOutput(...scope, id, target, index)
      if (result) setStatus(`Saved ${result.name}.`)
    } catch (error) { setStatus((error as Error).message) }
    finally { setBusy(false) }
  }

  return <section aria-label="Rendered outputs" className={styles.section}>
    <h3>Rendered outputs</h3>
    {!job ? <p className={styles.muted}>Completed jobs from Render will appear here.</p> : <>
      <label className={styles.field}>Render output<select value={job.id} disabled={busy}
        onChange={event => { setSelection(event.target.value); setFrame(1); setStatus('') }}>
        {completed.map(item => <option value={item.id} key={item.id}>
          {new Date(item.createdAt).toLocaleString()} · {item.settings.width} × {item.settings.height} · {item.frameCount} frame{item.frameCount === 1 ? '' : 's'}
        </option>)}
      </select></label>
      {url && <img src={url} alt="Selected rendered frame" className="max-h-80 w-full rounded object-contain" />}
      {previewError && <p role="status">{previewError}</p>}
      <label className={styles.field}>Delivery format<select value={target} disabled={busy}
        onChange={event => { setFormat(event.target.value as RenderDeliveryFormat); setStatus('') }}>
        {formats.map(([value, label]) => <option key={value} value={value} disabled={value === 'raw' && !job.raw}>{label}</option>)}
      </select></label>
      {usesFrame && job.frameCount > 1 && <ModelNumber label="Output frame" value={index + 1} min={1} max={job.frameCount} step={1}
        onChange={value => setFrame(Math.round(value))} disabled={busy} />}
      <div className={styles.exportActions}>
        <button className={styles.primary} type="button" disabled={busy} onClick={() => void save()}>{busy ? 'Exporting…' : 'Export output…'}</button>
        {busy && <button type="button" onClick={() => void desktopRender()!.cancelExport()}>Cancel export</button>}
      </div>
    </>}
    {(status || error) && <p role="status">{status || error}</p>}
  </section>
}
