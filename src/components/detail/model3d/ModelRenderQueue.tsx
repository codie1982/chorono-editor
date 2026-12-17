'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { desktopRender, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'
import ContextMenu from '@/components/ui/ContextMenu'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { formatBytes } from '@/lib/format/formatBytes'
import { deliveredPasses } from '@/lib/model3d/render/renderPasses'
import { ModelRenderResultDialog } from './ModelRenderResultDialog'
import { ModelOutputPreview } from './ModelOutputPreview'
import { useRenderFrame } from './useRenderFrame'
import styles from './ModelRenderWorkspace.module.css'

const states: Record<DesktopRenderJob['state'], string> = {
  preparing: 'Preparing', queued: 'Queued', rendering: 'Rendering', completed: 'Completed',
  cancelled: 'Cancelled', failed: 'Failed', interrupted: 'Interrupted',
}

/** Share button and native deletion eligibility without hiding the reason. */
function cannotTrash(job: DesktopRenderJob) {
  return job.removalBlocked ?? (['preparing', 'queued', 'rendering'].includes(job.state) ? 'Finish or cancel this render first.' : undefined)
}

/** Review render history in submission order. Each native job has one tile
 * and controls for its own rendered prefix, render state and delivery. */
export function ModelRenderQueue({ scope, jobs, job, frame, loading, error, onSelect, onFrame, onExport, onRerender }: {
  scope: RenderScope; jobs: readonly DesktopRenderJob[]; job?: DesktopRenderJob; frame: number
  loading: boolean; error: string
  onSelect(id: string): void; onFrame(frame: number): void; onExport(): void
  onRerender(job: DesktopRenderJob): void
}) {
  const [inspect, setInspect] = useState<string>()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<{ id: string; message: string }>()
  const [selection, setSelection] = useState<readonly string[]>()
  const [confirmation, setConfirmation] = useState<readonly DesktopRenderJob[]>()
  const [feedback, setFeedback] = useState('')
  const [temporarySize, setTemporarySize] = useState<number>()
  const anchor = useRef<string>()
  const strip = useRef<HTMLOListElement>(null)
  const ordered = jobs.slice().reverse()
  const selected = ordered.filter(item => selection?.includes(item.id) ?? item.id === job?.id)
  const [projectId, sceneId] = scope
  const [menu, setMenu] = useState<{ job: DesktopRenderJob; x: number; y: number }>()
  const active = job?.state === 'queued' || job?.state === 'rendering'
  const resumable = job?.state === 'cancelled' || job?.state === 'failed' || job?.state === 'interrupted'

  useEffect(() => {
    if (job && selection?.length && !selection.includes(job.id)) setSelection(undefined)
  }, [job?.id])
  useEffect(() => {
    let disposed = false, timer: ReturnType<typeof setTimeout>
    const update = async () => {
      try {
        const bytes = await desktopRender()?.temporarySize(projectId, sceneId)
        if (!disposed) setTemporarySize(bytes)
      } catch { if (!disposed) setTemporarySize(undefined) }
      if (!disposed) timer = setTimeout(update, 4000)
    }
    void update()
    return () => { disposed = true; clearTimeout(timer) }
  }, [projectId, sceneId, jobs.length, pending])

  /** Select relative to visual queue order, with a stable range origin. */
  function choose(id: string, event: Pick<MouseEvent, 'shiftKey' | 'metaKey' | 'ctrlKey'>) {
    setFailure(undefined)
    const current = selected.map(item => item.id)
    if (event.shiftKey) {
      const from = ordered.findIndex(item => item.id === (anchor.current ?? job?.id))
      const to = ordered.findIndex(item => item.id === id)
      const first = from < 0 ? to : from
      setSelection(ordered.slice(Math.min(first, to), Math.max(first, to) + 1).map(item => item.id))
    } else {
      anchor.current = id
      if (event.metaKey || event.ctrlKey) {
        const next = current.includes(id) ? current.filter(key => key !== id) : [...current, id]
        setSelection(next)
        if (!next.includes(id)) { if (next.length) onSelect(next.at(-1)!); return }
      } else setSelection(undefined)
    }
    onSelect(id)
  }

  /** Arrow keys navigate the queue while Shift extends the same selection. */
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!direction) return
    const next = Math.max(0, Math.min(ordered.length - 1, index + direction))
    if (next === index) return
    event.preventDefault()
    if (event.shiftKey && !anchor.current) anchor.current = ordered[index].id
    choose(ordered[next].id, event)
    strip.current?.querySelectorAll<HTMLButtonElement>('button[data-queue-select]')[next]?.focus()
  }

  /** Apply one confirmed batch and leave blocked jobs visible and selected. */
  async function trashSelected() {
    if (!confirmation || pending) return
    const allowed = confirmation.filter(item => !cannotTrash(item))
    setConfirmation(undefined)
    setFeedback('')
    setFailure(undefined)
    setPending(true)
    try {
      const result = await desktopRender()!.removeMany(...scope, allowed.map(item => item.id))
      const removed = new Set(result.removed)
      setSelection(selected.map(item => item.id).filter(id => !removed.has(id)))
      if (job && removed.has(job.id)) {
        const next = selected.find(item => !removed.has(item.id)) ?? jobs.find(item => !removed.has(item.id))
        if (next) onSelect(next.id)
      }
      setFeedback(`${result.removed.length} moved to Trash.`)
      if (result.blocked.length) setFailure({ id: result.blocked[0].id, message: result.blocked.map(item => item.reason).join(' ') })
    } catch (error) { setFailure({ id: allowed[0]?.id ?? '', message: (error as Error).message }) }
    finally { setPending(false) }
  }

  /** Apply a queue action only to the job selected when it was invoked. */
  const control = async (action: 'retry' | 'cancel' | 'remove' | 'save', id = job?.id) => {
    if (!id || pending) return
    const output = action === 'remove' ? jobs.find(item => item.id === id) : undefined
    const reason = output && cannotTrash(output)
    if (reason) { setFailure({ id, message: reason }); return }
    setFailure(undefined)
    setPending(true)
    try { await desktopRender()![action](...scope, id) }
    catch (error) { setFailure({ id, message: (error as Error).message }) }
    finally { setPending(false) }
  }

  return <section aria-label="Render queue" className={styles.preview}>
    {selected.length > 1 ? <div className={styles.queueComparison} role="region" aria-label="Selected render previews">
      {selected.map(item => <RenderComparisonCard key={item.id} scope={scope} job={item}
        onOpen={() => { setSelection(undefined); onSelect(item.id) }} />)}
    </div> : <ModelOutputPreview scope={scope} job={job} frame={frame} onFrame={onFrame} onExport={onExport}>
      {job && <>
        {job.state === 'completed' && <button type="button" className={styles.button} onClick={() => setInspect(job.id)}>
          Show layers ({deliveredPasses(job).length})
        </button>}
        <span className={styles.muted}>{formatBytes(job.imageBytes)} images</span>
        {job.state === 'completed' && <button type="button" className={styles.button} onClick={() => setInspect(job.id)}>Open output</button>}
        {active && <button type="button" className={styles.button} disabled={pending} onClick={() => void control('cancel')}>Cancel job</button>}
        {resumable && <button type="button" className={styles.button} disabled={pending} onClick={() => void control('retry')}>Resume job</button>}
        {job.warnings.length > 0 && <details className={styles.queueWarnings}>
          <summary>Warnings ({job.warnings.length})</summary>
          <ul>{job.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
        </details>}
      </>}
    </ModelOutputPreview>}
    {(failure?.message || error || job?.error) &&
      <p role="alert" className={styles.queueError}>{failure?.message || error || job?.error}</p>}
    {jobs.length > 0 ? <>
      <div className={styles.queueSummary}>
        <span aria-live="polite">{selected.length} selected · {formatBytes(selected.reduce((bytes, item) => bytes + (item.imageBytes ?? 0), 0))} images</span>
        <span title="Includes captured scene files, images and transient files from this queue.">Temporary files · {formatBytes(temporarySize ?? NaN)}</span>
        {selected.length > 1 && <button type="button" className={styles.button} disabled={pending || selected.length > 300 || !selected.some(item => !cannotTrash(item))}
          onClick={() => setConfirmation(selected)}>Move selected to Trash</button>}
        {feedback && <span role="status">{feedback}</span>}
      </div>
      <ol ref={strip} aria-label="Render jobs" className={styles.queueStrip}>
      {ordered.map((item, index) => <RenderJobTile key={item.id} scope={scope} job={item}
        selected={selected.some(value => value.id === item.id)} active={job?.id === item.id}
        onSelect={event => choose(item.id, event)} navigate={event => navigate(event, index)}
        onTrash={() => setConfirmation([item])} pending={pending}
        onMenu={['completed', 'cancelled', 'failed', 'interrupted'].includes(item.state) ? (x, y) => setMenu({ job: item, x, y }) : undefined} />)}
      </ol>
    </> : loading && <p role="status" className={styles.queueError}>Loading render queue…</p>}
    {confirmation && <RenderTrashConfirmation jobs={confirmation} onClose={() => setConfirmation(undefined)} onConfirm={() => void trashSelected()} />}
    {inspect && <ModelRenderResultDialog scope={scope} jobId={inspect} firstFrame={Math.max(0, frame - 1)} onClose={() => setInspect(undefined)} />}
    {menu && <ContextMenu x={menu.x} y={menu.y} autoFocus label="Render output actions" onClose={() => setMenu(undefined)}
      items={[
        ...(menu.job.state === 'completed' ? [{ kind: 'action' as const, label: 'Rerender…', onSelect: () => onRerender(menu.job) }] : []),
        ...(scope[0] && menu.job.state === 'completed' && menu.job.projectOutput && !menu.job.savedToProject
          ? [{ kind: 'action' as const, label: 'Save to project', disabled: pending, onSelect: () => void control('save', menu.job.id) }] : []),
        { kind: 'action', label: 'Move output to Trash', disabled: pending, onSelect: () => void control('remove', menu.job.id) },
      ]} />}
  </section>
}

/** Request a representative thumbnail only while the job's tile is visible.
 * New jobs scroll into view without moving keyboard focus. */
function RenderJobTile({ scope, job, selected, active, onSelect, navigate, onMenu, onTrash, pending }: {
  scope: RenderScope; job: DesktopRenderJob; selected: boolean; active: boolean
  onSelect(event: MouseEvent<HTMLButtonElement>): void; navigate(event: KeyboardEvent<HTMLButtonElement>): void
  onMenu?(x: number, y: number): void; onTrash(): void; pending: boolean
}) {
  const tile = useRef<HTMLButtonElement>(null)
  const visible = useRenderTileVisibility(tile)
  useEffect(() => {
    if (!active) return
    const element = tile.current!
    const strip = element.closest('ol')!
    const outer = strip.getBoundingClientRect()
    const inner = element.getBoundingClientRect()
    if (inner.left < outer.left) strip.scrollLeft += inner.left - outer.left - 8
    if (inner.right > outer.right) strip.scrollLeft += inner.right - outer.right + 8
  }, [active])
  const thumbnail = useRenderFrame(scope, visible && job.completed ? job.id : undefined, 0, 'thumbnail')
  const count = job.frameCount === 1 ? '1 frame' : `${job.frameCount} frames`
  const date = new Date(job.createdAt).toLocaleString()
  const running = job.state === 'rendering'
  const reason = cannotTrash(job)
  return <li data-render-state={job.state} data-frame-count={job.frameCount}>
    <button ref={tile} type="button" data-queue-select="" aria-pressed={selected} className={styles.queueTile} onClick={onSelect}
      onContextMenu={onMenu && (event => { event.preventDefault(); onMenu(event.clientX, event.clientY) })}
      onKeyDown={event => {
        navigate(event)
        if (!onMenu || event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
        event.preventDefault()
        const bounds = event.currentTarget.getBoundingClientRect()
        onMenu(bounds.left, bounds.bottom)
      }}>
      <span className={styles.queueThumbnail}>
        {thumbnail?.url && <img src={thumbnail.url} alt="" />}
      </span>
      <span className={styles.queueInfo}>
        <strong>{count}</strong>
        <span className={styles.jobState} data-state={job.state}>{states[job.state]}{job.projectOutput && job.savedToProject && ' · Saved'}{running ? ` · ${job.completed}/${job.frameCount}` : ''}</span>
        <time className={styles.muted} dateTime={job.createdAt} title={date}>{date}</time>
      </span>
      {selected && <span className={styles.queueCheck} aria-hidden="true">✓</span>}
    </button>
    <button type="button" className={styles.queueTrash} aria-label={`Move ${count} render to Trash`}
      aria-disabled={!!reason || pending} aria-description={reason} title={reason ?? 'Move output to Trash'}
      onClick={() => { if (!reason && !pending) onTrash() }}><WelcomeIcon name="trash" size={14} /></button>
  </li>
}

/** Request pixels only when a queue or comparison card is on screen. */
function useRenderTileVisibility(tile: RefObject<HTMLElement>) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!tile.current) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(tile.current)
    return () => observer.disconnect()
  }, [tile])
  return visible
}

/** Compare the first completed frame without changing a saved review position. */
function RenderComparisonCard({ scope, job, onOpen }: { scope: RenderScope; job: DesktopRenderJob; onOpen(): void }) {
  const tile = useRef<HTMLButtonElement>(null)
  const visible = useRenderTileVisibility(tile)
  const preview = useRenderFrame(scope, visible && job.completed ? job.id : undefined, 0, 'thumbnail')
  const camera = job.shots?.map(shot => shot.cameraName).filter((name, index, all) => all.indexOf(name) === index).join(', ') || job.cameraName || 'Camera'
  return <button type="button" ref={tile} className={styles.queueCompareCard} onClick={onOpen}>
    <span className={styles.queueCompareImage}>{preview?.url ? <img src={preview.url} alt="" /> : states[job.state]}</span>
    <strong>{job.target?.name ?? job.name ?? 'Render output'}</strong>
    <span title={camera}>{camera}</span>
    <small>{job.settings.width} × {job.settings.height} · {job.frameCount} frames · {formatBytes(job.imageBytes)}</small>
  </button>
}

/** Confirm a batch once and name any outputs that remain in the queue. */
function RenderTrashConfirmation({ jobs, onClose, onConfirm }: { jobs: readonly DesktopRenderJob[]; onClose(): void; onConfirm(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const allowed = jobs.filter(job => !cannotTrash(job))
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog className={styles.queueTrashDialog} ref={dialog} aria-label="Move render outputs to Trash" onCancel={event => { event.preventDefault(); onClose() }}>
    <strong>Move {allowed.length} {allowed.length === 1 ? 'output' : 'outputs'} to Trash?</strong>
    <p>{formatBytes(allowed.reduce((bytes, job) => bytes + (job.imageBytes ?? 0), 0))} of rendered images</p>
    <ul>{jobs.map(job => <li key={job.id}>{job.target?.name ?? job.name ?? 'Render output'} · {job.frameCount} frames · {formatBytes(job.imageBytes)}
      {cannotTrash(job) && <small>{cannotTrash(job)}</small>}
    </li>)}</ul>
    <div className={styles.actions}>
      <button type="button" className={styles.button} autoFocus onClick={onClose}>Cancel</button>
      <button type="button" className={styles.button} disabled={!allowed.length} onClick={onConfirm}>Move to Trash</button>
    </div>
  </dialog>
}
