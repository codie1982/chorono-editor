'use client'

import { useEffect, useRef, useState } from 'react'
import { desktopRender, type DesktopRenderJob, type RenderDeliveryFormat, type RenderScope } from '@/components/desktop/desktopRender'
import { useVideoFields } from '@/components/export/VideoFields'
import { DeliveryRange,useDeliveryRange } from './DeliveryRange'
import { DeliveryFields } from './DeliveryFields'
import { deliveryKind } from '@/lib/model3d/render/deliverySource'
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
export function ModelOutputExport({ output, onBusy, onVideo }: { output: ModelOutputSelection; onBusy(value:boolean):void; onVideo(value:boolean):void }) {
  const { scope, completed, job, frame, onSelect, onFrame, onRender, loading } = output
  const [format, setFormat] = useState<RenderDeliveryFormat>('png')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const index = Math.min(frame, job?.frameCount ?? 1) - 1
  const target = format === 'raw' && !job?.raw ? 'png' : format
  const usesFrame = deliveryKind(target)==='still'
  const video=useVideoFields(format)
  const isVideo=deliveryKind(format)==='video'
  useEffect(()=>{onVideo(isVideo)},[isVideo,onVideo])
  const range=useDeliveryRange(job?.id??'',job?.frameCount??1)
  const [name,setName]=useState('Render')
  const oddDimensions = !!job && (job.settings.width % 2 !== 0 || job.settings.height % 2 !== 0)
  const blocker = isVideo && oddDimensions ? 'Video requires an even width and height.' : isVideo?video.error:''

  /** Keep the chosen source, frame and format stable while the save dialog is open. */
  const save = async () => {
    if (!job || inFlight.current || blocker) return
    inFlight.current = true
    setBusy(true); onBusy(true)
    setStatus('Preparing delivery…')
    setError('')
    try {
      const result = await desktopRender()!.exportOutput(...scope, job.id, target, index, usesFrame?undefined:{name,from:range.from,count:range.count,...(isVideo?video.options:{})})
      setStatus(result ? `Saved ${result.name}.` : '')
    } catch (failure) { setStatus(''); setError((failure as Error).message) }
    finally { inFlight.current = false; setBusy(false); onBusy(false) }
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
            <DeliveryFields video={video} format={target} raw={job.raw} disabled={busy}
              change={next=>{ setFormat(next); setStatus(''); setError('') }} />
            {!usesFrame && <>
              <label className={styles.field}>File name<input maxLength={160} disabled={busy} value={name} onChange={e=>setName(e.target.value)} /></label>
              <DeliveryRange range={range} fps={job.fps} disabled={busy} sequence={deliveryKind(target)==='sequence'} />
            </>}
            {usesFrame && job.frameCount > 1 && <ModelNumber label="Output frame" value={index + 1} min={1} max={job.frameCount} step={1}
              onChange={value => onFrame(Math.round(value))} disabled={busy} />}
            {isVideo && oddDimensions && <p className={styles.warning}>{blocker}</p>}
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
