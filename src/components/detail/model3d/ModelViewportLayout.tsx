'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import { MODEL_VIEW_LABELS } from '@/lib/model3d/inspection/viewPresets'
import { decodeModelViewportPreferences, MODEL_VIEWPORT_LAYOUTS, promoteRigViewport, rigPreviewView, saveRigViewport, viewportSplitRatio,
  type ModelViewportLayoutId, type ModelViewportPanePreferences, type ModelViewportPreferences, type RigViewportSlot } from './modelViewportPreferences'
import { ModelRigViewportMenu } from './rig/ModelRigViewportMenu'
import { ModelRigViewTransfer } from './rig/ModelRigViewTransfer'

const minWidth = 186, minHeight = 148
const rigSpec = { areas: '"a b" "a c" "a d"', columns: 2, rows: 3, count: 4 }
const paneAreas = ['a', 'b', 'c', 'd'] as const
type Axis = 'x' | 'y'
export interface ModelViewportLayoutControls {
  active: boolean
  visible: boolean
  layout: ModelViewportLayoutId
  onLayout(layout: ModelViewportLayoutId): void
  layoutLocked?: boolean
  saveView?: ReactNode
  /** Present in a rig preview. Copy its view to the main editor on click. */
  onPromote?(): void
}

/** Host fixed layouts of up to four viewports over the same scene. Only UI
 * preferences are persisted, by the caller's stable scene/workspace key.
 * The session's memory survives dock remounts before a debounced disk write.
 * Compact tabs retain mounted panes and suspend hidden pane rendering. */
export function ModelViewportLayout({ storageKey, initialCamera, memory, rig = false, children }: {
  storageKey: string; initialCamera: ModelViewCamera; memory: Map<string, ModelViewportPreferences>
  rig?: boolean
  children(pane: ModelViewportPanePreferences, onChange: (patch: Partial<ModelViewportPanePreferences>) => void, controls: ModelViewportLayoutControls, index: number): ReactNode
}) {
  const [preferences, setPreferences] = useState(() => {
    try { return memory.get(storageKey) ?? decodeModelViewportPreferences(localStorage.getItem(storageKey), initialCamera, rig) }
    catch { return decodeModelViewportPreferences(null, initialCamera, rig) }
  })
  const [active, setActive] = useState(0)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [savedSlot, setSavedSlot] = useState<RigViewportSlot>()
  const host = useRef<HTMLDivElement>(null)
  const focusFirstPane = useRef(false)
  const focusMainView = useRef(false)
  const feedbackTimer = useRef<ReturnType<typeof setTimeout>>()
  const gesture = useRef<PointerGestureSession | null>(null)
  const { layout, panes, ratios } = preferences
  const spec = rig ? rigSpec : MODEL_VIEWPORT_LAYOUTS[layout]
  const activePane = Math.min(active, spec.count - 1)
  const visible = size.width > 0 && size.height > 0
  const compact = rig ? size.width < 370 || size.height < 267
    : (spec.columns === 2 && size.width < minWidth * 2) || (spec.rows === 2 && size.height < minHeight * 2)
  const savedRatio = ratios[layout] ?? { x: rig ? .74 : layout === 'three' ? .58 : .5, y: .5 }
  const clampRatio = (axis: Axis, value: number) => axis === 'x' && rig
    ? Math.min(1 - 118 / Math.max(370, size.width), Math.max(minWidth / Math.max(370, size.width), value))
    : viewportSplitRatio(value, axis === 'x' ? size.width : size.height, axis === 'x' ? minWidth : minHeight)
  const x = clampRatio('x', savedRatio.x), y = clampRatio('y', savedRatio.y)

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    setSize({ width: element.clientWidth, height: element.clientHeight })
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    memory.set(storageKey, preferences)
    if (focusFirstPane.current) {
      focusFirstPane.current = false
      host.current?.querySelector<HTMLButtonElement>('[data-viewport-settings]')?.focus({ preventScroll: true })
    }
    if (focusMainView.current) {
      focusMainView.current = false
      host.current?.querySelector<HTMLElement>('[data-model-viewport-canvas]')?.focus({ preventScroll: true })
    }
  }, [memory, storageKey, preferences])
  useEffect(() => {
    const flush = () => { try { localStorage.setItem(storageKey, JSON.stringify(memory.get(storageKey))) } catch { /* Profiles may disable storage. */ } }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [memory, storageKey])
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { localStorage.setItem(storageKey, JSON.stringify(preferences)) } catch { /* Layout still works in memory. */ }
    }, 180)
    return () => window.clearTimeout(timer)
  }, [storageKey, preferences])
  useEffect(() => () => { gesture.current?.dispose(); gesture.current = null }, [layout, compact, visible])
  useEffect(() => () => { clearTimeout(feedbackTimer.current) }, [])

  /** Save a UI preference and briefly identify the destination without touching scene history. */
  const saveView = (slot: RigViewportSlot, step: boolean) => {
    setPreferences(current => saveRigViewport(current, slot, step))
    clearTimeout(feedbackTimer.current)
    setSavedSlot(slot)
    feedbackTimer.current = setTimeout(() => setSavedSlot(undefined), 1000)
  }

  const setLayout = (next: ModelViewportLayoutId) => {
    if (rig) return
    focusFirstPane.current = activePane >= MODEL_VIEWPORT_LAYOUTS[next].count
    setActive(current => Math.min(current, MODEL_VIEWPORT_LAYOUTS[next].count - 1))
    setPreferences(current => ({ ...current, layout: next }))
  }
  const setRatio = (axis: Axis, value: number) => setPreferences(current => {
    if (current.layout !== layout) return current
    const next = clampRatio(axis, value), currentRatio = current.ratios[layout] ?? savedRatio
    return currentRatio[axis] === next ? current : { ...current, ratios: { ...current.ratios, [layout]: { ...currentRatio, [axis]: next } } }
  })
  /** One captured pointer owns the temporary resize. Cancel restores the
   * position at drag start and leaves model resources and history untouched. */
  const beginResize = (axis: Axis, event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || gesture.current || !host.current) return
    event.preventDefault(); event.currentTarget.focus({ preventScroll: true })
    const bounds = host.current.getBoundingClientRect(), start = savedRatio[axis]
    const move = (sample: PointerGestureSample) => setRatio(axis, axis === 'x'
      ? (sample.clientX - bounds.left) / bounds.width : (sample.clientY - bounds.top) / bounds.height)
    gesture.current = new PointerGestureSession({ eventTarget: event.currentTarget.ownerDocument.defaultView ?? window, move, up: sample => { move(sample); gesture.current = null },
      cancel: () => {
        setPreferences(current => current.layout === layout
          ? { ...current, ratios: { ...current.ratios, [layout]: { ...(current.ratios[layout] ?? savedRatio), [axis]: start } } } : current)
        gesture.current = null
      }, diagnostics: { owner: 'model3d.viewport-divider' } }, event)
  }
  const divider = (axis: Axis, ratio: number, style: CSSProperties) => <div role="separator" tabIndex={0}
    aria-label={`Resize ${axis === 'x' ? 'viewport columns' : 'viewport rows'}`} aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
    aria-valuemin={Math.round(clampRatio(axis, 0) * 100)} aria-valuemax={Math.round(clampRatio(axis, 1) * 100)} aria-valuenow={Math.round(ratio * 100)}
    onPointerDown={event => beginResize(axis, event)} onKeyDown={event => {
      const before = axis === 'x' ? 'ArrowLeft' : 'ArrowUp', after = axis === 'x' ? 'ArrowRight' : 'ArrowDown'
      if (event.key !== before && event.key !== after) return
      event.preventDefault(); event.stopPropagation(); setRatio(axis, ratio + (event.key === before ? -.05 : .05))
    }}
    className={`absolute z-40 touch-none bg-slate-600/50 transition-colors hover:bg-sky-500 focus-visible:bg-sky-500 focus-visible:outline-none ${axis === 'x'
      ? 'inset-y-0 w-1.5 -translate-x-1/2 cursor-col-resize' : 'right-0 h-1.5 -translate-y-1/2 cursor-row-resize'}`} style={style} />

  const patchPane = (index: number, patch: Partial<ModelViewportPanePreferences>) => setPreferences(current => {
    const next = rig && patch.camera ? { ...patch, rigFramed: true as const } : patch
    if (Object.entries(next).every(([key, value]) => current.panes[index][key as keyof ModelViewportPanePreferences] === value)) return current
    return { ...current, panes: current.panes.map((item, i) => i === index ? { ...item, ...next } : item) }
  })

  return <div ref={host} className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden" aria-label="3D viewport layout">
    {compact && <div role="group" aria-label="Switch viewport" className="flex shrink-0 gap-1 overflow-auto bg-slate-900 p-1">
      {panes.slice(0, spec.count).map((pane, index) => <button key={index} type="button" onClick={() => setActive(index)} aria-pressed={activePane === index}
        data-rig-view-slot={rig && index > 0 ? index : undefined}
        className={`shrink-0 rounded px-2 py-1 text-xs text-slate-200 focus-visible:outline focus-visible:outline-sky-400 aria-pressed:bg-sky-900 ${savedSlot === index ? 'ring-2 ring-inset ring-yellow-400' : ''}`}>
        {rig ? index ? `${index} · ${MODEL_VIEW_LABELS[pane.preset ?? pane.camera.projection]}` : 'Main view' : `Viewport ${index + 1}`}</button>)}
    </div>}
    <div className="relative grid min-h-0 min-w-0 flex-1" style={{
      gridTemplateAreas: compact ? '"a"' : spec.areas,
      gridTemplateColumns: spec.columns === 2 && !compact ? `minmax(0, ${x}fr) minmax(0, ${1 - x}fr)` : 'minmax(0, 1fr)',
      gridTemplateRows: compact ? 'minmax(0, 1fr)' : rig ? 'repeat(3, minmax(0, 1fr))'
        : spec.rows === 2 ? `minmax(0, ${y}fr) minmax(0, ${1 - y}fr)` : 'minmax(0, 1fr)',
    }}>
      {panes.slice(0, spec.count).map((pane, index) => {
        const shown = !compact || activePane === index
        const preview = rig && index > 0
        return <div key={index} className="relative min-h-0 min-w-0 overflow-hidden" style={{ gridArea: compact ? 'a' : paneAreas[index] }} hidden={!shown}
          data-rig-view-slot={preview ? index : undefined}
          onFocusCapture={() => setActive(index)} onPointerDownCapture={() => setActive(index)}>
          {children(pane, patch => patchPane(index, patch), {
            active: rig ? index === 0 : activePane === index, visible: visible && shown, layout, onLayout: setLayout,
            saveView: rig && index === 0 && shown ? <ModelRigViewTransfer layout={host} nextSlot={preferences.nextRigSlot ?? 1} onSave={saveView} /> : undefined,
            layoutLocked: rig, onPromote: preview ? () => {
              focusMainView.current = true
              setPreferences(current => promoteRigViewport(current, index))
              setActive(0)
            } : undefined,
          }, index)}
          {preview && <ModelRigViewportMenu pane={pane} index={index} onView={preset => patchPane(index, rigPreviewView(pane.camera, preset))} />}
          {savedSlot === index && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[41] ring-2 ring-inset ring-yellow-400" />}
        </div>
      })}
      {visible && !compact && spec.columns === 2 && divider('x', x, { left: `${x * 100}%` })}
      {visible && !compact && spec.rows === 2 && divider('y', y, { top: `${y * 100}%`, left: layout === 'three' ? `${x * 100}%` : 0 })}
    </div>
    {rig && <span role="status" className="sr-only">{savedSlot && `View saved to Rig preview ${savedSlot}.`}</span>}
  </div>
}
