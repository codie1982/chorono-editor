'use client'
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import DockLayout from '@/components/dock/DockLayout'
import DockOuterEdges from '@/components/dock/DockOuterEdges'
import { DockDragProvider } from '@/components/dock/dragContext'
import { findLeafOfPanel } from '@/components/dock/layoutOps'
import { DockPanelWindowPortals, dockedPanelLayout, dockWindowSections, useDockPanelWindows } from '@/components/desktop/DockPanelWindows'
import { DesktopMenuSlot } from '@/components/desktop/DesktopMenuBar'
import { useInactiveSurface } from '@/components/ui/useInactiveSurface'
import type { PanelRegistry } from '@/components/dock/registry'
import { useDockLayout } from '@/components/dock/useDockLayout'
import { createModelPanelLayout, MODEL_PANEL_IDS, MODEL_PANEL_STORAGE_KEY, REQUIRED_MODEL_PANELS } from './modelPanelLayout'
import type { ModelWorkspace } from './modelWorkspaces'
import styles from '../ItemDetailWorkspace.module.css'

/** Owns only the 3D editor's local arrangement. Source edits and selections
 * live in the model detail workspace; layout changes never enter scene Undo. */
export function ModelPanelDock({ registry, focused, workspace, desktop }: { registry: PanelRegistry; focused: boolean; workspace: ModelWorkspace; desktop?: boolean }) {
  const ids = workspace === 'animation' ? [...MODEL_PANEL_IDS] : MODEL_PANEL_IDS.filter(id => id !== 'timeline')
  const createDefault = useCallback(() => createModelPanelLayout(workspace), [workspace])
  const dock = useDockLayout(ids, {
    storageKey: `${MODEL_PANEL_STORAGE_KEY}.${workspace}`, createDefault,
    requiredPanelIds: REQUIRED_MODEL_PANELS,
  })
  const ref = useRef<HTMLDivElement>(null)
  const compactId = useId()
  const [compact, setCompact] = useState(false)
  const [compactPanel, setCompactPanel] = useState<string>('viewport')
  useEffect(() => {
    const host = ref.current
    if (!host) return
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 900))
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  const windows = useDockPanelWindows(`model-${workspace}`, !!desktop && !focused)
  const dockedLayout = dockedPanelLayout(dock.layout, windows)
  const compactOrder = workspace === 'modeling' ? ['viewport', 'explorer', 'properties'] as const : ids
  const visiblePanels = compactOrder.filter(id => !!findLeafOfPanel(dockedLayout, id))
  const activeCompactPanel = visiblePanels.includes(compactPanel as typeof MODEL_PANEL_IDS[number]) ? compactPanel : 'viewport'
  const compactViewportHidden = activeCompactPanel !== 'viewport'
  const compactViewport = useInactiveSurface<HTMLDivElement>(compactViewportHidden)
  /** Move focus and activate the adjacent visible panel, wrapping at the ends. */
  const navigateCompactPanels = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = visiblePanels.findIndex(id => id === activeCompactPanel)
    const count = visiblePanels.length
    const indices: Record<string, number> = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count,
      Home: 0, End: count - 1 }
    const next = Object.hasOwn(indices, event.key) ? indices[event.key] : undefined
    if (next === undefined || !count || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    setCompactPanel(visiblePanels[next])
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[next]?.focus()
  }
  /** Restore a missing panel near its relevant 3D work surface. */
  const showPanel = (id: string) => dock.dispatchRestorePanel(id, id === 'properties' || id === 'timeline' ? 'viewport' : 'explorer')
  const menuRegistry = new Map(Array.from(registry).filter(([id]) => ids.some(candidate => candidate === id)))
  return <section className={styles.modelDock} aria-label="3D panel workspace" ref={ref}>
    {desktop && <>
      <DesktopMenuSlot name="Window" sections={dockWindowSections({
        layout: dock.layout, registry: menuRegistry, panels: windows,
        show: showPanel, hide: dock.dispatchClosePanel, reset: dock.resetLayout, required: REQUIRED_MODEL_PANELS,
      })} />
      <DockPanelWindowPortals panels={windows} registry={menuRegistry} onDock={showPanel} />
    </>}
    {!focused && !desktop && <div className={styles.modelPanelToolbar}>
      <span className="text-[11px] uppercase tracking-wide text-slate-400">3D panels</span>
      <div className="flex-1" />
      <details className={styles.modelPanelMenu}>
        <summary aria-label="Manage 3D panels">Panels ▾</summary>
        <div className={styles.modelPanelMenuBody}>
          {ids.map(id => {
            const present = visiblePanels.includes(id)
            return <button type="button" key={id} aria-label={`${present ? 'Hide' : 'Show'} ${registry.get(id)?.title ?? id}`} aria-pressed={present} disabled={id === 'viewport' || id === 'explorer'}
              onClick={() => present ? dock.dispatchClosePanel(id) : showPanel(id)}>
              <span aria-hidden="true">{present ? '☑' : '☐'}</span> {registry.get(id)?.title ?? id}
            </button>
          })}
          <button type="button" onClick={dock.resetLayout}>Reset panel layout</button>
        </div>
      </details>
    </div>}
    {focused ? <div className="min-h-0 flex-1">{registry.get('viewport')?.render()}</div>
      : compact ? <>
        <div className={styles.modelCompactTabs} data-dock-tabs="" role="tablist" aria-label="3D panels" onKeyDown={navigateCompactPanels}>
          {visiblePanels.map(id => <button key={id} type="button" role="tab" aria-selected={id === activeCompactPanel}
            id={`${compactId}-${id}-tab`} aria-controls={id === activeCompactPanel || desktop && id === 'viewport' ? `${compactId}-${id}-panel` : undefined}
            tabIndex={id === activeCompactPanel ? 0 : -1}
            className={id === activeCompactPanel ? styles.modelCompactTabActive : ''} onClick={() => setCompactPanel(id)}>{registry.get(id)?.title ?? id}</button>)}
        </div>
        {desktop ? <div className="relative min-h-0 flex-1 overflow-hidden">
          <div ref={compactViewport} className="absolute inset-0 overflow-hidden" role="tabpanel" id={`${compactId}-viewport-panel`} aria-labelledby={`${compactId}-viewport-tab`}
            aria-hidden={compactViewportHidden || undefined} hidden={compactViewportHidden}>
            {registry.get('viewport')?.render()}
          </div>
          {compactViewportHidden && <div className="absolute inset-0 overflow-hidden" role="tabpanel" id={`${compactId}-${activeCompactPanel}-panel`} aria-labelledby={`${compactId}-${activeCompactPanel}-tab`}>
            {registry.get(activeCompactPanel)?.render()}
          </div>}
        </div> : <div className="min-h-0 flex-1 overflow-hidden" role="tabpanel" id={`${compactId}-${activeCompactPanel}-panel`} aria-labelledby={`${compactId}-${activeCompactPanel}-tab`}>
          {registry.get(activeCompactPanel)?.render()}
        </div>}
      </> : <DockDragProvider onDrop={dock.dispatchDrop} theme="model3d">
        <div className="relative min-h-0 flex-1 h-full">
          <ModelDockTree registry={registry} dock={dock} layout={dockedLayout} />
        </div>
      </DockDragProvider>}
  </section>
}

/** Gives the outer edge detector a ref to the actual split canvas. */
function ModelDockTree({ registry, dock, layout }: { registry: PanelRegistry; dock: ReturnType<typeof useDockLayout>; layout: ReturnType<typeof useDockLayout>['layout'] }) {
  const containerRef = useRef<HTMLDivElement>(null)
  return <div ref={containerRef} className="relative h-full min-h-0">
    <DockOuterEdges containerRef={containerRef} theme="model3d" />
    <DockLayout node={layout} registry={registry} onTabSelect={dock.dispatchTab}
      onClosePanel={dock.dispatchClosePanel} onResize={dock.dispatchResize}
      onCollapse={dock.dispatchCollapse} theme="model3d" />
  </div>
}
