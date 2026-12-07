'use client'

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import { MODEL_VIEW_LABELS } from '@/lib/model3d/inspection/viewPresets'
import { decodeModelViewportPreferences, MODEL_VIEWPORT_LAYOUTS, promoteRigViewport, rigPreviewView, saveRigViewport, viewportSplitRatio,
  type ModelViewportLayoutId, type ModelViewportPanePreferences, type ModelViewportPreferences, type RigViewportSlot } from './modelViewportPreferences'
import { ModelRigViewportMenu } from './rig/ModelRigViewportMenu'
import { ModelRigViewTransfer } from './rig/ModelRigViewTransfer'
import type { ModelViewportLayoutState } from './useModelViewportLayoutState'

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

/** Host up to four panes for the current layout state and suspend rendering
 * in viewports hidden by compact navigation. */
export function ModelViewportLayout({ state, rig = false, children }: {
  state: ModelViewportLayoutState; rig?: boolean
  children(pane: ModelViewportPanePreferences, onChange: (patch: Partial<ModelViewportPanePreferences>) => void, controls: ModelViewportLayoutControls, index: number): ReactNode
}) {
  const { preferences, active } = useSyncExternalStore(state.subscribe, state.getSnapshot, state.getSnapshot)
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
    if (focusFirstPane.current) {
      focusFirstPane.current = false
      host.current?.querySelector<HTMLButtonElement>('[data-viewport-settings]')?.focus({ preventScroll: true })
    }
    if (focusMainView.current) {
      focusMainView.current = false
      host.current?.querySelector<HTMLElement>('[data-model-viewport-canvas]')?.focus({ preventScroll: true })
    }
  }, [preferences])
  useEffect(() => () => { gesture.current?.dispose(); gesture.current = null }, [layout, compact, visible])
  useEffect(() => () => { clearTimeout(feedbackTimer.current) }, [])

  /** Save a UI preference and briefly identify the destination without touching scene history. */
  const saveView = (slot: RigViewportSlot, step: boolean) => {
    state.saveRigView(slot, step)
    clearTimeout(feedbackTimer.current)
    setSavedSlot(slot)
    feedbackTimer.current = setTimeout(() => setSavedSlot(undefined), 1000)
  }

  const setLayout = (next: ModelViewportLayoutId) => {
    if (rig) return
    focusFirstPane.current = activePane >= MODEL_VIEWPORT_LAYOUTS[next].count
    state.setLayout(next)
  }
  const setRatio = (axis: Axis, value: number) => state.resize(layout, axis, clampRatio(axis, value), savedRatio)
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
        state.resize(layout, axis, start, savedRatio)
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

  const patchPane = (index: number, patch: Partial<ModelViewportPanePreferences>) =>
    state.patchPane(index, rig && patch.camera ? { ...patch, rigFramed: true } : patch)

  return <div ref={host} className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden" aria-label="3D viewport layout">
    {compact && <div role="group" aria-label="Switch viewport" className="flex shrink-0 gap-1 overflow-auto bg-slate-900 p-1">
      {panes.slice(0, spec.count).map((pane, index) => <button key={index} type="button" onClick={() => state.activate(index)} aria-pressed={activePane === index}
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
          onFocusCapture={() => state.activate(index)} onPointerDownCapture={() => state.activate(index)}>
          {children(pane, patch => patchPane(index, patch), {
            active: rig ? index === 0 : activePane === index, visible: visible && shown, layout, onLayout: setLayout,
            saveView: rig && index === 0 && shown ? <ModelRigViewTransfer layout={host} nextSlot={preferences.nextRigSlot ?? 1} onSave={saveView} /> : undefined,
            layoutLocked: rig, onPromote: preview ? () => {
              focusMainView.current = true
              state.promoteRigView(index)
              state.activate(0)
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
