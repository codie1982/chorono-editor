'use client'

import { useEffect, useRef, useState } from 'react'
import { desktopRender, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'
import { ModelOutputPreview } from './ModelOutputPreview'
import { useRenderFrame } from './useRenderFrame'
import styles from './ModelRenderWorkspace.module.css'

const states: Record<DesktopRenderJob['state'], string> = {
  preparing: 'Preparing', queued: 'Queued', rendering: 'Rendering', completed: 'Completed',
  cancelled: 'Cancelled', failed: 'Failed', interrupted: 'Interrupted',
}

/** Review render history in submission order. Each native job has one tile
 * and controls for its own rendered prefix, render state and delivery. */
export function ModelRenderQueue({ scope, jobs, job, frame, loading, error, onSelect, onFrame, onExport }: {
  scope: RenderScope; jobs: readonly DesktopRenderJob[]; job?: DesktopRenderJob; frame: number
  loading: boolean; error: string
  onSelect(id: string): void; onFrame(frame: number): void; onExport(): void
}) {
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<{ id: string; message: string }>()
  const active = job?.state === 'queued' || job?.state === 'rendering'
  const resumable = job?.state === 'cancelled' || job?.state === 'failed' || job?.state === 'interrupted'

  /** Apply a queue action only to the job selected when it was invoked. */
  const control = async (action: 'retry' | 'cancel') => {
    if (!job || pending) return
    setFailure(undefined)
    setPending(true)
    try { await desktopRender()![action](...scope, job.id) }
    catch (error) { setFailure({ id: job.id, message: (error as Error).message }) }
    finally { setPending(false) }
  }

  return <section aria-label="Render queue" className={styles.preview}>
    <ModelOutputPreview scope={scope} job={job} frame={frame} onFrame={onFrame} onExport={onExport}>
      {job && <>
        {active && <button type="button" className={styles.button} disabled={pending} onClick={() => void control('cancel')}>Cancel job</button>}
        {resumable && <button type="button" className={styles.button} disabled={pending} onClick={() => void control('retry')}>Resume job</button>}
        {job.warnings.length > 0 && <details className={styles.queueWarnings}>
          <summary>Warnings ({job.warnings.length})</summary>
          <ul>{job.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
        </details>}
      </>}
    </ModelOutputPreview>
    {(error || job?.error || failure?.id === job?.id && failure?.message) &&
      <p role="alert" className={styles.queueError}>{error || (failure?.id === job?.id ? failure?.message : '') || job?.error}</p>}
    {jobs.length > 0 ? <ol aria-label="Render jobs" className={styles.queueStrip}>
      {jobs.slice().reverse().map(item => <RenderJobTile key={item.id} scope={scope} job={item}
        selected={job?.id === item.id} onSelect={() => onSelect(item.id)} />)}
    </ol> : loading && <p role="status" className={styles.queueError}>Loading render queue…</p>}
  </section>
}

/** Request a representative thumbnail only while the job's tile is visible.
 * New jobs scroll into view without moving keyboard focus. */
function RenderJobTile({ scope, job, selected, onSelect }: {
  scope: RenderScope; job: DesktopRenderJob; selected: boolean; onSelect(): void
}) {
  const tile = useRef<HTMLButtonElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const element = tile.current!
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!selected) return
    const element = tile.current!
    const strip = element.closest('ol')!
    const outer = strip.getBoundingClientRect()
    const inner = element.getBoundingClientRect()
    if (inner.left < outer.left) strip.scrollLeft += inner.left - outer.left - 8
    if (inner.right > outer.right) strip.scrollLeft += inner.right - outer.right + 8
  }, [selected])
  const thumbnail = useRenderFrame(scope, visible && job.completed ? job.id : undefined, 0, 'thumbnail')
  const count = job.frameCount === 1 ? '1 frame' : `${job.frameCount} frames`
  const date = new Date(job.createdAt).toLocaleString()
  const running = job.state === 'rendering'
  return <li data-render-state={job.state} data-frame-count={job.frameCount}>
    <button ref={tile} type="button" aria-pressed={selected} className={styles.queueTile} onClick={onSelect}>
      <span className={styles.queueThumbnail}>
        {thumbnail?.url && <img src={thumbnail.url} alt="" />}
      </span>
      <span className={styles.queueInfo}>
        <strong>{count}</strong>
        <span className={styles.jobState} data-state={job.state}>{states[job.state]}{running ? ` · ${job.completed}/${job.frameCount}` : ''}</span>
        <time className={styles.muted} dateTime={job.createdAt} title={date}>{date}</time>
      </span>
    </button>
  </li>
}
