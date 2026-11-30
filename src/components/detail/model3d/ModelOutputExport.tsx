'use client'

import { useRef, useState } from 'react'
import { desktopRender, type DesktopRenderJob, type RenderDeliveryFormat, type RenderScope } from '@/components/desktop/desktopRender'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

export interface ModelOutputSelection {
  scope: RenderScope
  completed: readonly DesktopRenderJob[]
  job?: DesktopRenderJob
  frame: number
  onSelect(id: string): void
  onFrame(frame: number): void
  onRender(): void
  loading: boolean
  error: string
}

/** Deliver a completed job's retained pixels. Frame inspection belongs to the
 * Render viewport and shares this selection through the model detail workspace. */
export function ModelOutputExport({ output }: { output: ModelOutputSelection }) {
  const { scope, completed, job, frame, onSelect, onFrame, onRender, loading } = output
  const [format, setFormat] = useState<RenderDeliveryFormat>('png')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const index = Math.min(frame, job?.frameCount ?? 1) - 1
  const target = format === 'raw' && !job?.raw ? 'png' : format
  const usesFrame = target !== 'mp4' && target !== 'webm' && target !== 'sequence'
  const oddDimensions = !!job && (job.settings.width % 2 !== 0 || job.settings.height % 2 !== 0)
  const blocker = target === 'mp4' && oddDimensions ? 'MP4 requires an even width and height.' : ''

  /** Keep the chosen source, frame and format stable while the save dialog is open. */
  const save = async () => {
    if (!job || inFlight.current || blocker) return
    inFlight.current = true
    setBusy(true)
    setStatus('Preparing delivery…')
    setError('')
    try {
      const result = await desktopRender()!.exportOutput(...scope, job.id, target, index)
      setStatus(result ? `Saved ${result.name}.` : '')
    } catch (failure) { setStatus(''); setError((failure as Error).message) }
    finally { inFlight.current = false; setBusy(false) }
  }

  return <section aria-label="Rendered outputs" className={styles.outputExport}>
    <div className={styles.scroll}>
      {!job ? <div className={styles.empty}>
        <p>{loading ? 'Loading rendered outputs…' : 'No completed renders for this scene.'}</p>
        {!loading && <button type="button" className={styles.button} onClick={onRender}>Open Render</button>}
      </div> : <>
        <label className={styles.field}>Render output
          <select value={job.id} disabled={busy} onChange={event => { onSelect(event.target.value); setStatus(''); setError('') }}>
            {completed.map(item => <option value={item.id} key={item.id}>
              {new Date(item.createdAt).toLocaleString()} · {item.settings.width} × {item.settings.height}
            </option>)}
          </select>
        </label>
        <dl className={styles.facts}>
          <dt>Resolution</dt><dd>{job.settings.width} × {job.settings.height} px</dd>
          <dt>Frames</dt><dd>{job.frameCount}{job.frameCount > 1 ? ` · ${job.fps} fps` : ''}</dd>
          <dt>Device</dt><dd>{job.settings.device.toUpperCase()}</dd>
        </dl>
        <section className={styles.group} aria-label="Delivery settings">
          <h3 className={styles.groupTitle}>Delivery</h3>
          <div className={styles.fields}>
            <label className={styles.field}>Delivery format
              <select value={target} disabled={busy} onChange={event => { setFormat(event.target.value as RenderDeliveryFormat); setStatus(''); setError('') }}>
                <optgroup label="Image">
                  <option value="png">PNG</option><option value="jpeg">JPEG</option><option value="webp">WebP</option>
                  <option value="raw" disabled={!job.raw}>RAW · RGBA32F</option>
                </optgroup>
                <optgroup label="Sequence and video">
                  <option value="sequence">PNG sequence · ZIP</option>
                  <option value="mp4">MP4 / H.264</option><option value="webm">WebM / VP9</option>
                </optgroup>
              </select>
            </label>
            {usesFrame && job.frameCount > 1 && <ModelNumber label="Output frame" value={index + 1} min={1} max={job.frameCount} step={1}
              onChange={value => onFrame(Math.round(value))} disabled={busy} />}
            {blocker && <p className={styles.warning}>{blocker}</p>}
          </div>
        </section>
      </>}
      {output.error && <p role="alert" className={styles.warning}>{output.error}</p>}
    </div>
    {job && <div className={styles.footer}>
      {status && <p role="status" className={styles.hint}>{status}</p>}
      {error && <p role="alert" className={styles.warning}>{error}</p>}
      <button className={styles.primary} type="button" disabled={busy || !!blocker} onClick={() => void save()}>
        <WelcomeIcon name="download" size={14} />{busy ? 'Exporting…' : 'Export output…'}
      </button>
      {busy && <button type="button" className={styles.button} onClick={() => void desktopRender()!.cancelExport()
        .catch(failure => setError(failure.message))}>Cancel export</button>}
    </div>}
  </section>
}
