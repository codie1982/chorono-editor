'use client'
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import DockLayout from '@/components/dock/DockLayout'
import DockOuterEdges, { ROOT_LEAF_ID } from '@/components/dock/DockOuterEdges'
import { WorkbenchWindow } from '@/components/dock/WorkbenchWindow'
import { DockDragProvider, useDockDrag } from '@/components/dock/dragContext'
import { findLeafOfPanel, removePanel } from '@/components/dock/layoutOps'
import { DockPanelWindowPortals, dockedPanelLayout, dockWindowSections, useDockPanelWindows } from '@/components/desktop/DockPanelWindows'
import { DesktopMenuSlot } from '@/components/desktop/DesktopMenuBar'
import { useInactiveSurface } from '@/components/ui/useInactiveSurface'
import type { PanelRegistry } from '@/components/dock/registry'
import { useDockLayout } from '@/components/dock/useDockLayout'
import { createMaterialPair, createModelPanelLayout, findMaterialPair, migrateMaterialDock, migrateSimulationDock, modelPanelOrder,
  MATERIAL_PREVIEW_RATIO, MODEL_PANEL_STORAGE_KEY, MODEL_LOOK_AT_PANEL, MODEL_WIRE_PANEL, MODELING_OBJECT_TOOL_PANEL, MODELING_SNAP_PANEL, REQUIRED_MATERIAL_PANELS, REQUIRED_MODEL_PANELS, type ModelAnimationLayout, type ModelDockLayout } from './modelPanelLayout'
import type { ModelSimulationTask } from './simulation/ModelSimulationTasks'
import type { ModelPanelRequest } from './ModelDesktopWorkspaceMenus'
import { ModelDesktopSettings } from './ModelDesktopSettings'
import type { ModelWorkspace } from './modelWorkspaces'
import styles from '../ItemDetailWorkspace.module.css'

/** Owns only the 3D editor's local arrangement. Source edits and selections
 * live in the model detail workspace; layout changes never enter scene Undo. */
export function ModelPanelDock({ registry, focused, layout, animationLayout = 'timeline', simulationTask = 'particles', desktop, panelRequest, revealViewport, workspace = layout, objectToolOpen, onPanelClosed }: {
  registry: PanelRegistry; focused: boolean; layout: ModelDockLayout; animationLayout?: ModelAnimationLayout
  simulationTask?: ModelSimulationTask
  desktop?: boolean; panelRequest?: ModelPanelRequest; revealViewport?: number; workspace?: ModelWorkspace; objectToolOpen?: boolean; onPanelClosed?(id: string): void
}) {
  const ids = modelPanelOrder(layout, animationLayout, simulationTask)
  const material = layout === 'material'
  const required: readonly string[] = material ? REQUIRED_MATERIAL_PANELS : REQUIRED_MODEL_PANELS
  const createDefault = useCallback(() => createModelPanelLayout(layout, animationLayout, simulationTask), [layout, animationLayout, simulationTask])
  const particleWorkspace = layout === 'simulation' && simulationTask === 'particles'
  const profile = layout === 'simulation' && !particleWorkspace ? `simulation-${simulationTask}` : layout
  const layoutStorage = particleWorkspace ? 'simulation-workspace'
    : layout === 'animation' && animationLayout !== 'timeline' ? `animation-${animationLayout}` : profile
  const dock = useDockLayout(ids, {
    storageKey: `${MODEL_PANEL_STORAGE_KEY}.${layoutStorage}`, createDefault,
    requiredPanelIds: required, migrateSaved: material ? migrateMaterialDock : particleWorkspace ? migrateSimulationDock : undefined,
  })
  const ref = useRef<HTMLDivElement>(null)
  const compactId = useId()
  const [compact, setCompact] = useState(false)
  const [compactPanel, setCompactPanel] = useState<string>(layout === 'export' ? 'properties' : 'viewport')
  const [compactMaterialRatio, setCompactMaterialRatio] = useState(MATERIAL_PREVIEW_RATIO)
  useEffect(() => {
    const host = ref.current
    if (!host) return
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 900))
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!revealViewport) return
    setCompactPanel('viewport')
    ref.current?.ownerDocument.getElementById(`${compactId}-viewport-tab`)?.focus()
  }, [compactId, revealViewport])
  const windows = useDockPanelWindows(`model-${profile}`, !!desktop && !focused && layout !== 'render')
  const [floating, setFloating] = useState<Record<string, { x: number; y: number } | null>>({})
  const resetLayout = () => { setFloating({}); dock.resetLayout() }
  const hideObjectTool = layout === 'modeling' && !objectToolOpen
  const { closeWindow, openWindow } = windows
  const notifyPanelClosed = useRef(onPanelClosed)
  notifyPanelClosed.current = onPanelClosed
  useEffect(() => { if (hideObjectTool) closeWindow(MODELING_OBJECT_TOOL_PANEL) }, [hideObjectTool, closeWindow])
  const visibleLayout = Object.keys(floating).reduce((tree, id) => removePanel(tree, id), dockedPanelLayout(dock.layout, windows))
  const dockedLayout = hideObjectTool ? removePanel(visibleLayout, MODELING_OBJECT_TOOL_PANEL) : visibleLayout
  const dismissFloating = useCallback((id: string) => {
    setFloating(current => {
      if (!Object.hasOwn(current, id)) return current
      const next = { ...current }
      delete next[id]
      return next
    })
  }, [])
  const closePanel = (id: string) => {
    dismissFloating(id)
    dock.dispatchClosePanel(id)
    onPanelClosed?.(id)
  }
  const visiblePanels = ids.filter(id => !!findLeafOfPanel(dockedLayout, id))
  const hasViewport = visiblePanels.includes('viewport')
  const hasMaterialPair = material && hasViewport && visiblePanels.includes('material-graph')
  const compactPanels = hasMaterialPair ? visiblePanels.filter(id => id !== 'material-graph') : visiblePanels
  const compactTarget = hasMaterialPair && compactPanel === 'material-graph' ? 'viewport' : compactPanel
  const activeCompactPanel = compactPanels.includes(compactTarget) ? compactTarget : compactPanels[0]
  const compactViewportHidden = activeCompactPanel !== 'viewport'
  const compactViewport = useInactiveSurface<HTMLDivElement>(compactViewportHidden)
  const keepRenderSettings = layout === 'render' && compactPanels.includes('properties')
  const compactPropertiesHidden = activeCompactPanel !== 'properties'
  const compactProperties = useInactiveSurface<HTMLDivElement>(compactPropertiesHidden)
  /** Move focus and activate the adjacent visible panel, wrapping at the ends. */
  const navigateCompactPanels = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = compactPanels.findIndex(id => id === activeCompactPanel)
    const count = compactPanels.length
    const indices: Record<string, number> = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count,
      Home: 0, End: count - 1 }
    const next = Object.hasOwn(indices, event.key) ? indices[event.key] : undefined
    if (next === undefined || !count || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    setCompactPanel(compactPanels[next])
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[next]?.focus()
  }
  /** Restore a missing panel or activate its existing dock tab and compact view. */
  const { dispatchRestorePanel, dispatchDrop } = dock
  const showPanel = useCallback((id: string) => {
    dismissFloating(id)
    const inspectorTool = [MODEL_LOOK_AT_PANEL, MODEL_WIRE_PANEL, MODELING_OBJECT_TOOL_PANEL, MODELING_SNAP_PANEL].includes(id)
    const neighbor = inspectorTool ? 'properties' : id === 'texture-image' ? 'atlas'
      : id === 'properties' || id === 'timeline' || id === 'curve-editor' ? 'viewport' : 'explorer'
    dispatchRestorePanel(id, neighbor)
    setCompactPanel(id)
  }, [dismissFloating, dispatchRestorePanel])
  const handledPanel = useRef<typeof panelRequest>(undefined)
  useEffect(() => {
    if (!panelRequest || panelRequest === handledPanel.current || focused) return
    handledPanel.current = panelRequest
    const detached = windows.openWindows.find(({ id }) => id === panelRequest.panel)
    if (panelRequest.dockEdge) {
      dismissFloating(panelRequest.panel)
      if (detached) windows.closeWindow(detached.id)
      dispatchDrop(panelRequest.panel, ROOT_LEAF_ID, panelRequest.dockEdge)
      setCompactPanel(panelRequest.panel)
      return
    }
    const id = panelRequest.panel
    const panel = registry.get(id)
    if (detached && panel) { openWindow(panel); return }
    if (!findLeafOfPanel(dock.layout, id)) {
      if (panelRequest.native && panel && openWindow(panel, () => notifyPanelClosed.current?.(id))) {
        dismissFloating(id)
        return
      }
      if (panelRequest.float) {
        setFloating(current => Object.hasOwn(current, id) ? current : { ...current, [id]: null })
        return
      }
    }
    showPanel(id)
  }, [panelRequest, focused, registry, windows.openWindows, closeWindow, openWindow, dispatchDrop, showPanel, dock.layout, dismissFloating])
  const menuRegistry = new Map(Array.from(registry).filter(([id]) => ids.includes(id) && (!hideObjectTool || id !== MODELING_OBJECT_TOOL_PANEL)))
  const dockRegistry: PanelRegistry = windows.enabled ? new Map(Array.from(registry, ([id, panel]) => [
    id, ids.includes(id) ? { ...panel, openInWindow: () => windows.openWindow(panel) } : panel,
  ])) : registry
  const compactDefinition = activeCompactPanel ? dockRegistry.get(activeCompactPanel) : undefined
  /** Keep both Material surfaces visible in the compact primary tab, using the saved workspace divider when available. */
  const renderCompactViewport = () => {
    if (!hasMaterialPair) return registry.get('viewport')?.render()
    const pair = findMaterialPair(dockedLayout)
    return <DockLayout node={createMaterialPair(pair?.ratio ?? compactMaterialRatio, pair?.id)} registry={registry} theme="model3d"
      onTabSelect={() => {}} onResize={(splitId, ratio) => {
        if (pair) dock.dispatchResize(splitId, ratio)
        else setCompactMaterialRatio(Math.max(.1, Math.min(.9, ratio)))
      }} renderLeaf={leaf => {
        const panel = registry.get(leaf.panels[leaf.activeIndex])
        return <div className={styles.modelCompactPane}>
          <h3>{panel?.title}</h3>
          <div className="min-h-0 flex-1">{panel?.render()}</div>
        </div>
      }} />
  }
  return <section className={styles.modelDock} aria-label="3D panel workspace" ref={ref}>
    {desktop && <>
      <ModelDesktopSettings workspace={workspace} sections={[{ id: 'layout', content: <button type="button"
        className="desktop-project-button" onClick={resetLayout}>Reset 3D Panel Layout</button> }]} />
      <DesktopMenuSlot name="Window" sections={dockWindowSections({
        layout: dock.layout, registry: menuRegistry, panels: windows,
        show: showPanel, hide: closePanel, reset: resetLayout, required, allowRequiredWindows: true,
      })} />
      <DockPanelWindowPortals panels={windows} registry={menuRegistry} onDock={showPanel} />
    </>}
    {!focused && !desktop && <div className={styles.modelPanelToolbar}>
      <span className="text-[11px] uppercase tracking-wide text-slate-400">3D panels</span>
      <div className="flex-1" />
      <details className={styles.modelPanelMenu}>
        <summary aria-label="Manage 3D panels">Panels ▾</summary>
        <div className={styles.modelPanelMenuBody}>
          {ids.filter(id => menuRegistry.has(id)).map(id => {
            const present = visiblePanels.includes(id)
            return <button type="button" key={id} aria-label={`${present ? 'Hide' : 'Show'} ${registry.get(id)?.title ?? id}`} aria-pressed={present} disabled={required.includes(id)}
              onClick={() => present ? closePanel(id) : showPanel(id)}>
              <span aria-hidden="true">{present ? '☑' : '☐'}</span> {registry.get(id)?.title ?? id}
            </button>
          })}
          <button type="button" onClick={resetLayout}>Reset panel layout</button>
        </div>
      </details>
    </div>}
    {focused ? <div className="min-h-0 flex-1">{registry.get('viewport')?.render()}</div>
      : !visiblePanels.length ? <p className="m-auto px-3 text-sm text-slate-300">Panels are open in separate windows. Use Window to dock them.</p>
      : compact ? <>
        <div className="flex min-w-0 border-b border-slate-700">
        <div className={`${styles.modelCompactTabs} min-w-0 flex-1`} data-dock-tabs="" role="tablist" aria-label="3D panels" onKeyDown={navigateCompactPanels}>
          {compactPanels.map(id => <button key={id} type="button" role="tab" aria-selected={id === activeCompactPanel}
            id={`${compactId}-${id}-tab`} aria-controls={id === activeCompactPanel || desktop && id === 'viewport' ? `${compactId}-${id}-panel` : undefined}
            tabIndex={id === activeCompactPanel ? 0 : -1}
            className={id === activeCompactPanel ? styles.modelCompactTabActive : ''} onClick={() => setCompactPanel(id)}>
            {hasMaterialPair && id === 'viewport' ? 'Viewport & Editor' : registry.get(id)?.title ?? id}
          </button>)}
        </div>
        {compactDefinition?.openInWindow && <button type="button" className={styles.workspaceTab}
          aria-label={`Open ${compactDefinition.title} in Window`} title={`Open ${compactDefinition.title} in Window`} onClick={compactDefinition.openInWindow}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <path d="M8 3h5v5m0-5L7 9M6 4H3v9h9v-3" />
          </svg>
        </button>}
        </div>
        {desktop ? <div className="relative min-h-0 flex-1 overflow-hidden">
          {hasViewport && <div ref={compactViewport} className="absolute inset-0 overflow-hidden" role="tabpanel" id={`${compactId}-viewport-panel`} aria-labelledby={`${compactId}-viewport-tab`}
            aria-hidden={compactViewportHidden || undefined} hidden={compactViewportHidden}>
            {renderCompactViewport()}
          </div>}
          {keepRenderSettings && <div ref={compactProperties} className="absolute inset-0 overflow-hidden" role="tabpanel"
            id={`${compactId}-properties-panel`} aria-labelledby={`${compactId}-properties-tab`} hidden={compactPropertiesHidden}>
            {registry.get('properties')?.render()}
          </div>}
          {compactViewportHidden && (!keepRenderSettings || compactPropertiesHidden) && <div className="absolute inset-0 overflow-hidden" role="tabpanel" id={`${compactId}-${activeCompactPanel}-panel`} aria-labelledby={`${compactId}-${activeCompactPanel}-tab`}>
            {registry.get(activeCompactPanel)?.render()}
          </div>}
        </div> : <div className="min-h-0 flex-1 overflow-hidden" role="tabpanel" id={`${compactId}-${activeCompactPanel}-panel`} aria-labelledby={`${compactId}-${activeCompactPanel}-tab`}>
          {activeCompactPanel === 'viewport' ? renderCompactViewport() : registry.get(activeCompactPanel)?.render()}
        </div>}
      </> : null}
    {!focused && <DockDragProvider theme="model3d" onDrop={(id, leaf, edge) => {
      dismissFloating(id); dispatchDrop(id, leaf, edge); setCompactPanel(id)
    }} onFloat={desktop ? (id, point, target) => {
      if (target || required.includes(id) || Object.hasOwn(floating, id)) return false
      setFloating(current => ({ ...current, [id]: { x: point.x - 70, y: point.y - 14 } }))
      return true
    } : undefined}>
      {!!visiblePanels.length && !compact && <div className="relative min-h-0 flex-1 h-full">
        <ModelDockTree registry={dockRegistry} dock={dock} layout={dockedLayout} onClosePanel={closePanel} />
      </div>}
      {Object.entries(floating).map(([id, point]) => {
        const panel = menuRegistry.get(id)
        if (!panel || windows.openWindows.some(entry => entry.id === id)) return null
        return <WorkbenchWindow key={id} id={`model-${profile}-${id}`} title={panel.title} label={`${panel.title} panel`}
          panel icon={panel.title.slice(0, 2)} startAt={point ?? undefined} onClose={() => closePanel(id)}
          onDock={edge => { dismissFloating(id); dispatchDrop(id, ROOT_LEAF_ID, edge) }}
          help={<FloatingModelPanelActions id={id} title={panel.title} onDock={() => showPanel(id)}
            onWindow={windows.enabled ? () => windows.openWindow(panel) : undefined} />}>
          {panel.render()}
        </WorkbenchWindow>
      })}
    </DockDragProvider>}
  </section>
}

/** Gives the outer edge detector a ref to the actual split canvas. */
function ModelDockTree({ registry, dock, layout, onClosePanel }: { registry: PanelRegistry; dock: ReturnType<typeof useDockLayout>; layout: ReturnType<typeof useDockLayout>['layout']; onClosePanel(id: string): void }) {
  const containerRef = useRef<HTMLDivElement>(null)
  return <div ref={containerRef} className="relative h-full min-h-0">
    <DockOuterEdges containerRef={containerRef} theme="model3d" />
    <DockLayout node={layout} registry={registry} onTabSelect={dock.dispatchTab}
      onClosePanel={onClosePanel} onResize={dock.dispatchResize}
      onCollapse={dock.dispatchCollapse} theme="model3d" />
  </div>
}

/** Reuse the dock drop zones for a window's docking handle. The normal
 * window title keeps its own repositioning gesture. */
function FloatingModelPanelActions({ id, title, onDock, onWindow }: {
  id: string; title: string; onDock(): void; onWindow?(): void
}) {
  const { beginDrag } = useDockDrag()
  return <div className="flex items-center gap-1">
    <button type="button" className="desktop-menu-trigger touch-none" title="Click to dock or drag to another panel"
      onPointerDown={event => beginDrag(id, 'model-floating', event)} onClick={onDock}>Dock panel</button>
    {onWindow && <button type="button" className="desktop-menu-trigger" title={`Open ${title} in Window`} onClick={onWindow}>Open in Window</button>}
  </div>
}
