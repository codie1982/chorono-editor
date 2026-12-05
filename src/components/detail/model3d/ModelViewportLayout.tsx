'use client'

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import { MODEL_VIEWPORT_LAYOUTS, viewportSplitRatio, type ModelViewportLayoutId, type ModelViewportPanePreferences } from './modelViewportPreferences'
import type { ModelViewportLayoutState } from './useModelViewportLayoutState'

const minWidth = 186, minHeight = 148
const paneAreas = ['a', 'b', 'c', 'd'] as const
type Axis = 'x' | 'y'
export interface ModelViewportLayoutControls {
  active: boolean
  visible: boolean
  layout: ModelViewportLayoutId
  onLayout(layout: ModelViewportLayoutId): void
}

/** Host up to four panes for the current layout state and suspend rendering
 * in viewports hidden by compact navigation. */
export function ModelViewportLayout({ state, children }: {
  state: ModelViewportLayoutState
  children(pane: ModelViewportPanePreferences, onChange: (patch: Partial<ModelViewportPanePreferences>) => void, controls: ModelViewportLayoutControls, index: number): ReactNode
}) {
  const { preferences, active: activePane } = useSyncExternalStore(state.subscribe, state.getSnapshot, state.getSnapshot)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const host = useRef<HTMLDivElement>(null)
  const focusFirstPane = useRef(false)
  const gesture = useRef<PointerGestureSession | null>(null)
  const { layout, panes, ratios } = preferences
  const spec = MODEL_VIEWPORT_LAYOUTS[layout]
  const visible = size.width > 0 && size.height > 0
  const compact = (spec.columns === 2 && size.width < minWidth * 2) || (spec.rows === 2 && size.height < minHeight * 2)
  const savedRatio = ratios[layout] ?? { x: layout === 'three' ? .58 : .5, y: .5 }
  const clampRatio = (axis: Axis, value: number) => viewportSplitRatio(value, axis === 'x' ? size.width : size.height, axis === 'x' ? minWidth : minHeight)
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
  }, [preferences])
  useEffect(() => () => { gesture.current?.dispose(); gesture.current = null }, [layout, compact, visible])

  const setLayout = (next: ModelViewportLayoutId) => {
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

  return <div ref={host} className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden" aria-label="3D viewport layout">
    {compact && <div role="group" aria-label="Switch viewport" className="flex shrink-0 gap-1 overflow-auto bg-slate-900 p-1">
      {panes.slice(0, spec.count).map((_pane, index) => <button key={index} type="button" onClick={() => state.activate(index)} aria-pressed={activePane === index}
        className="rounded px-2 py-1 text-xs text-slate-200 focus-visible:outline focus-visible:outline-sky-400 aria-pressed:bg-sky-900">Viewport {index + 1}</button>)}
    </div>}
    <div className="relative grid min-h-0 min-w-0 flex-1" style={{
      gridTemplateAreas: compact ? '"a"' : spec.areas,
      gridTemplateColumns: spec.columns === 2 && !compact ? `minmax(0, ${x}fr) minmax(0, ${1 - x}fr)` : 'minmax(0, 1fr)',
      gridTemplateRows: spec.rows === 2 && !compact ? `minmax(0, ${y}fr) minmax(0, ${1 - y}fr)` : 'minmax(0, 1fr)',
    }}>
      {panes.slice(0, spec.count).map((pane, index) => {
        const shown = !compact || activePane === index
        return <div key={index} className="min-h-0 min-w-0 overflow-hidden" style={{ gridArea: compact ? 'a' : paneAreas[index] }} hidden={!shown}
          onFocusCapture={() => state.activate(index)} onPointerDownCapture={() => state.activate(index)}>
          {children(pane, patch => state.patchPane(index, patch), { active: activePane === index, visible: visible && shown, layout, onLayout: setLayout }, index)}
        </div>
      })}
      {visible && !compact && spec.columns === 2 && divider('x', x, { left: `${x * 100}%` })}
      {visible && !compact && spec.rows === 2 && divider('y', y, { top: `${y * 100}%`, left: layout === 'three' ? `${x * 100}%` : 0 })}
    </div>
  </div>
}
