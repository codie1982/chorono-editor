'use client'

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import type { RenderPass } from '@/lib/model3d/render/renderPasses'
import { ModelOutputLayers } from './ModelOutputLayers'
import ContextMenu from '@/components/ui/ContextMenu'
import { desktopRender, type DesktopRenderJob } from '@/components/desktop/desktopRender'
import type { ModelOutputSelection } from './ModelOutputExport'
import { outputDragType } from './ModelCompositionTimeline'
import { renderEngineLabels } from './ModelRenderProduction'
import { useRenderFrame } from './useRenderFrame'
import styles from './ModelExportComposition.module.css'
import render from './ModelRenderWorkspace.module.css'

const viewNames = { list: 'List', details: 'Details', thumbnails: 'Thumbnails' } as const
type OutputView = keyof typeof viewNames
interface LibraryView { view: OutputView; size: number; width: number }

const preferenceKey = 'chorono.render-outputs.library.v1'
const initialView: LibraryView = { view: 'thumbnails', size: 96, width: 19 }
const minWidth = 14, maxWidth = 37, minSize = 56, maxSize = 176
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Browse completed render jobs. View preferences belong to this editor
 * installation; selecting, resizing and adding cards leaves the jobs intact. */
export function ModelRenderOutputLibrary({ output, disabled, label, onAdd, onRerender }: {
  output: ModelOutputSelection
  disabled: boolean
  label(job: DesktopRenderJob): string
  onAdd(id: string, passes?: RenderPass[]): void
  onRerender(job: DesktopRenderJob): void
}) {
  const panelId = useId()
  const [preferences, setPreferences] = useState(initialView)
  const [loaded, setLoaded] = useState(false)
  const [menu, setMenu] = useState<{ job: DesktopRenderJob; x: number; y: number }>()
  const drag = useRef<{ pointer: number; origin: number; share: number; width: number }>()
  const [resizing, setResizing] = useState(false)
  const [removeError, setRemoveError] = useState('')
  const [removing, setRemoving] = useState(false)

  useEffect(() => {
    try {
      const value = JSON.parse(localStorage.getItem(preferenceKey) ?? 'null') as Partial<LibraryView> | null
      if (value) setPreferences({
        view: value.view && Object.hasOwn(viewNames, value.view) ? value.view : initialView.view,
        size: typeof value.size === 'number' && Number.isFinite(value.size) ? clamp(value.size, minSize, maxSize) : initialView.size,
        width: typeof value.width === 'number' && Number.isFinite(value.width) ? clamp(value.width, minWidth, maxWidth) : initialView.width,
      })
    } catch { /* Use editor defaults when preferences cannot be read. */ }
    setLoaded(true)
  }, [])
  useEffect(() => {
    if (!loaded) return
    try { localStorage.setItem(preferenceKey, JSON.stringify(preferences)) } catch { /* Keep the current view in memory. */ }
  }, [loaded, preferences])

  const resize = (width: number) => setPreferences(current => ({ ...current, width: clamp(Math.round(width), minWidth, maxWidth) }))
  const openMenu = (job: DesktopRenderJob, x: number, y: number) => setMenu({ job, x, y })
  /** Keep a timeline reference error visible after the menu closes. */
  const remove = async (id: string) => {
    setRemoving(true)
    setRemoveError('')
    try { await desktopRender()!.remove(...output.scope, id) }
    catch (error) { setRemoveError((error as Error).message) }
    finally { setRemoving(false) }
  }
  return <aside className={styles.library} aria-label="Render Outputs" style={{
    '--library-width': `${preferences.width}cqw`, '--thumbnail-size': `${preferences.size}px`,
  } as CSSProperties}>
    <header className={styles.libraryHeader}>
      <h2>Render Outputs</h2>
      <label className={styles.viewControl}>View
        <select aria-label="Render output view" value={preferences.view} onChange={event => {
          const view = event.target.value as OutputView
          setPreferences(current => ({ ...current, view }))
        }}>
          {Object.entries(viewNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>
      {preferences.view !== 'list' && <label className={styles.sizeControl}>
        <span>Preview size <output aria-hidden="true">{preferences.size}px</output></span>
        <input type="range" aria-label="Render preview size" min={minSize} max={maxSize} step={8} value={preferences.size}
          aria-valuetext={`${preferences.size} pixels`} onChange={event => {
            const size = Number(event.target.value)
            setPreferences(current => ({ ...current, size }))
          }} />
      </label>}
    </header>
    {removeError && <p role="alert" className={render.queueError}>{removeError}</p>}
    <div id={panelId} className={styles.libraryScroll}>
      {output.completed.length > 0 ? <ul className={styles.outputItems} data-output-view={preferences.view}>
        {output.completed.map(job => <RenderOutputCard key={job.id} job={job} output={output} disabled={disabled} view={preferences.view}
          label={label(job)} add={passes => onAdd(job.id, passes)} openMenu={(x, y) => openMenu(job, x, y)} />)}
      </ul> : <div className={styles.empty}>
        <p>{output.loading ? 'Loading rendered outputs…' : 'No completed renders.'}</p>
        {!output.loading && <button type="button" className={render.button} onClick={output.onRender}>Open Render</button>}
      </div>}
    </div>
    <div className={styles.libraryDivider} data-resizing={resizing} role="separator" tabIndex={0}
      aria-label="Resize Render Outputs" aria-orientation="vertical" aria-controls={panelId}
      aria-valuemin={minWidth} aria-valuemax={maxWidth} aria-valuenow={preferences.width} aria-valuetext={`${preferences.width} percent`}
      onPointerDown={event => {
        if (event.button !== 0) return
        const panel = event.currentTarget.parentElement
        const width = panel?.parentElement?.getBoundingClientRect().width
        if (!panel || !width) return
        drag.current = { pointer: event.pointerId, origin: event.clientX, share: panel.getBoundingClientRect().width / width * 100, width }
        event.currentTarget.setPointerCapture(event.pointerId)
        setResizing(true)
      }}
      onPointerMove={event => {
        const active = drag.current
        if (active?.pointer === event.pointerId) resize(active.share + (event.clientX - active.origin) * 100 / active.width)
      }}
      onLostPointerCapture={() => { drag.current = undefined; setResizing(false) }}
      onKeyDown={event => {
        const step = event.shiftKey ? 5 : 1
        const widths: Record<string, number> = {
          ArrowLeft: preferences.width - step, ArrowRight: preferences.width + step, Home: minWidth, End: maxWidth,
        }
        if (!Object.hasOwn(widths, event.key)) return
        event.preventDefault()
        resize(widths[event.key])
      }} />
    {menu && <ContextMenu x={menu.x} y={menu.y} label="Render output actions" autoFocus
      onClose={() => setMenu(undefined)} items={[
        { kind: 'action', label: 'Rerender…', disabled, onSelect: () => onRerender(menu.job) },
        { kind: 'action', label: 'Add to timeline', disabled, onSelect: () => onAdd(menu.job.id) },
        { kind: 'action', label: 'Move output to Trash', disabled: disabled || removing, onSelect: () => void remove(menu.job.id) },
      ]} />}
  </aside>
}

/** Reuse one card's selection, drag and keyboard actions across all layouts. */
function RenderOutputCard({ job, output, disabled, view, label, add, openMenu }: {
  job: DesktopRenderJob; output: ModelOutputSelection; disabled: boolean; view: OutputView; label: string
  add(passes?: RenderPass[]): void; openMenu(x: number, y: number): void
}) {
  const thumbnail = useRenderFrame(output.scope, view === 'list' ? undefined : job.id, 0, 'thumbnail')
  return <li className={styles.outputCard} onContextMenu={event => {
    event.preventDefault()
    openMenu(event.clientX, event.clientY)
  }}>
    <button type="button" draggable={!disabled} className={styles.cardPreview} aria-pressed={output.job?.id === job.id}
      title={label} onClick={() => output.onSelect(job.id)} onDragStart={event => event.dataTransfer.setData(outputDragType, job.id)}
      onKeyDown={event => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
        event.preventDefault()
        const bounds = event.currentTarget.getBoundingClientRect()
        openMenu(bounds.left, bounds.bottom)
      }}>
      {view !== 'list' && <span className={styles.thumbnail}>{thumbnail?.url && <img src={thumbnail.url} alt="" />}</span>}
      <span className={styles.cardInfo}>
        <strong>{label}</strong>
        <small>{job.frameCount} {job.frameCount === 1 ? 'frame' : 'frames'}{view === 'details'
          && ` · ${job.settings.width} × ${job.settings.height} · ${job.fps} fps`}</small>
        {view === 'details' && <small>{renderEngineLabels[job.settings.renderer]}{job.target?.mode === 'only' && ' · Isolated'}</small>}
        {view === 'details' && <time dateTime={job.createdAt}>{new Date(job.createdAt).toLocaleString()}</time>}
      </span>
    </button>
    <button type="button" className={`${render.button} ${styles.cardAdd}`} disabled={disabled} aria-label={`Add ${label} to timeline`}
      title="Add to timeline" onClick={() => add()}>+</button>
    <ModelOutputLayers job={job} scope={output.scope} disabled={disabled} add={add} />
  </li>
}
