'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import DockLayout from '@/components/dock/DockLayout'
import { DockDragProvider } from '@/components/dock/dragContext'
import { addPanelToLayout, findLeaf, findLeafOfPanel } from '@/components/dock/layoutOps'
import { makeRegistry } from '@/components/dock/registry'
import type { DockLeaf, DockNode } from '@/components/dock/types'
import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { useDockLayout } from '@/components/dock/useDockLayout'
import { DockPanelWindowPortals, dockedPanelLayout, dockWindowSections, useDockPanelWindows } from '../DockPanelWindows'
import type { GameInspectionMemory } from './gameInspection'
import type { GameLibraryViewMemory } from './GameContentLibrary'
import styles from './gameWorkspace.module.css'

const viewportId = 'game-viewport'
const explorerId = 'game-explorer'
const inspectorId = 'game-inspector'
const compactToolsId = 'game-compact-tools'
const compactOutputId = 'game-compact-output'
const compactStackId = 'game-compact-stack'
const mainAndOutputId = 'game-main-and-output'
const outputLeafId = 'game-output-leaf'
const libraryMigrationKey = 'chorono.gameDock.contentLibraryAdded.v1'
const libraryTab = { id: 'game-content-library', title: 'Content Library' } as const
const outputTabs = [
  { id: 'game-timeline', title: 'Timeline' },
  { id: 'game-console', title: 'Console' },
  { id: 'game-asset-details', title: 'Asset Details' },
  { id: 'game-build-output', title: 'Build Output' },
] as const
export type GameOutputTab = (typeof outputTabs)[number]['id']
const bottomTabs = [libraryTab, ...outputTabs] as const
const bottomIds = bottomTabs.map(tab => tab.id)
const panelIds = [explorerId, viewportId, inspectorId, ...bottomIds]
const requiredPanels = [viewportId]
export type GameCreateAction = 'setup' | 'settings' | 'level' | 'empty' | 'player' | 'wall' | 'sensor'
export type GameEntityCreateAction = Exclude<GameCreateAction, 'setup' | 'settings' | 'level'>

const panelCommands = makeRegistry([
  { id: explorerId, title: 'Game Explorer', render: () => null },
  { id: viewportId, title: 'Game Viewport', closable: false, render: () => null },
  { id: inspectorId, title: 'Game Inspector', render: () => null },
  ...bottomTabs.map(tab => ({ ...tab, render: () => null })),
])

/** Create one stable Game leaf per panel. The layout uses the shared native dock. */
function leaf(panelId: string): DockLeaf {
  return { kind: 'leaf', id: panelId + '-leaf', panels: [panelId], activeIndex: 0 }
}

/** Initial wide layout. Split sizes and attached panel placement belong to the desktop profile. */
function defaultGameLayout(): DockNode {
  return withOutputDock({ kind: 'split', id: 'game-dock-left', direction: 'h', ratio: .26, children: [
    leaf(explorerId),
    { kind: 'split', id: 'game-dock-right', direction: 'h', ratio: .67, children: [leaf(viewportId), leaf(inspectorId)] },
  ] })
}

/** Extend the editable area with a tabbed lower dock using the existing layout model. */
function withOutputDock(main: DockNode, panels: readonly string[] = bottomIds): DockNode {
  return { kind: 'split', id: mainAndOutputId, direction: 'v', ratio: .68, children: [
    main, { kind: 'leaf', id: outputLeafId, panels: [...panels], activeIndex: 0 },
  ] }
}

/** Restore Content Library in the lower dock, preserving existing tab splits. */
function showLibraryAtBottom(layout: DockNode): DockNode {
  const existing = findLeafOfPanel(layout, libraryTab.id)
  const anchor = findLeaf(layout, outputLeafId)?.panels[0]
  if (existing || anchor) return addPanelToLayout(layout, libraryTab.id, anchor)
  return withOutputDock(layout, [libraryTab.id])
}

/** Add new panels once. Subsequent loads honor an explicitly closed Library. */
function migrateGameLayout(layout: DockNode): DockNode {
  if (window.localStorage.getItem(libraryMigrationKey) || findLeafOfPanel(layout, libraryTab.id)) return layout
  const oldOutputKey = 'chorono.gameDock.outputAdded.v1'
  return !window.localStorage.getItem(oldOutputKey) && !outputTabs.some(tab => findLeafOfPanel(layout, tab.id))
    ? withOutputDock(layout) : showLibraryAtBottom(layout)
}

/** Give the shell's Window menu and Game workbench one layout and popout owner. */
export function useGameDock(enabled: boolean, locked = false, hasLevel = false) {
  const layout = useDockLayout(panelIds, {
    enabled, storageKey: 'chorono.gameDockLayout.v1', createDefault: defaultGameLayout, requiredPanelIds: requiredPanels,
    migrateSaved: migrateGameLayout,
  })
  useEffect(() => {
    if (!enabled) return
    // The saved layout is read by useDockLayout before recording the migration.
    try { window.localStorage.setItem(libraryMigrationKey, 'true') } catch { /* Session layout is still usable. */ }
  }, [enabled])
  const windows = useDockPanelWindows('game', enabled && hasLevel)
  const requestCreate = useRef<((action: GameCreateAction) => void) | null>(null)
  const inspectionMemory = useRef<GameInspectionMemory>()
  const libraryViewMemory = useRef<GameLibraryViewMemory>()
  const [inspectorRequest, setInspectorRequest] = useState(0)
  /** Restore the Library to the lower dock even after the entire leaf was closed. */
  const restorePanel = (id: string) => {
    if (id === libraryTab.id) layout.applyLayoutPreset(showLibraryAtBottom(layout.layout))
    else layout.dispatchRestorePanel(id)
  }
  /** Show a newly created source card in its current Library owner. */
  const revealLibrary = () => {
    const detached = windows.openWindows.find(entry => entry.id === libraryTab.id)
    if (detached) detached.child.focus()
    else restorePanel(libraryTab.id)
  }
  /** Bring the owning Inspector forward wherever its current panel is open. */
  const revealInspector = () => {
    const detached = windows.openWindows.find(entry => entry.id === inspectorId)
    if (detached) detached.child.focus()
    else layout.dispatchRestorePanel(inspectorId, explorerId)
    setInspectorRequest(request => request + 1)
  }
  const windowSections = dockWindowSections({
    layout: layout.layout, registry: panelCommands, panels: windows, required: requiredPanels,
    show: restorePanel, hide: layout.dispatchClosePanel, reset: layout.resetLayout,
  })
  const createSections: ToolbarMenuSection[] = [{ label: 'Game source', items: ([
    ['level', 'New level…'], ['empty', 'New object…'], ['player', 'Add player…'], ['wall', 'Add wall…'], ['sensor', 'Add sensor…'],
  ] as const).map(([action, label]) => ({
    kind: 'action', label, disabled: locked || !hasLevel, onSelect: () => requestCreate.current?.(action),
  })) }]
  const gameSections: ToolbarMenuSection[] = [{ label: 'Game', items: [
    { kind: 'action', label: 'New Game…', disabled: locked, onSelect: () => requestCreate.current?.('setup') },
    { kind: 'action', label: 'Game Settings…', disabled: locked || !hasLevel, onSelect: () => requestCreate.current?.('settings') },
  ] }]
  return {
    layout, windows, locked, requestCreate, createSections, gameSections, restorePanel, revealInspector, revealLibrary, inspectorRequest,
    inspectionMemory, libraryViewMemory,
    windowSections: !hasLevel ? [] : locked ? windowSections.map(section => ({
      ...section, items: section.items.map(item => ({ ...item, disabled: true })),
    })) : windowSections,
  }
}

type GameDock = ReturnType<typeof useGameDock>

/** Render the shared dock and windows. At narrow zoom, keep the viewport above
 * a tabbed Explorer/Inspector region while retaining the saved wide layout.
 */
export function GameDockLayout({ dock, explorer, viewport, inspector, library, output, sceneTools, onViewportMove }: {
  dock: GameDock; explorer: ReactNode; viewport: ReactNode; inspector: ReactNode
  library: ReactNode; output: Record<GameOutputTab, ReactNode>; sceneTools?: ReactNode
  onViewportMove?(): void
}) {
  const container = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  const [compactTab, setCompactTab] = useState(explorerId)
  const [compactOutput, setCompactOutput] = useState<(typeof bottomIds)[number]>(libraryTab.id)
  const [viewportHost, setViewportHost] = useState<HTMLDivElement>()
  useLayoutEffect(() => {
    const owner = container.current?.ownerDocument
    if (!owner) return
    const host = owner.createElement('div')
    host.style.display = 'contents'
    setViewportHost(host)
  }, [])

  /** Move the same mounted viewport between dock slots. Its running world,
   * render controls and focus memory survive compact and wide layout changes. */
  const mountViewport = useCallback((slot: HTMLDivElement | null) => {
    if (!slot || !viewportHost || viewportHost.parentNode === slot) return
    if (viewportHost.parentNode) onViewportMove?.()
    slot.appendChild(viewportHost)
  }, [viewportHost, onViewportMove])
  useEffect(() => {
    if (!container.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 700))
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (dock.inspectorRequest) setCompactTab(inspectorId)
  }, [dock.inspectorRequest])

  const { layout, windows, locked } = dock
  const visible = dockedPanelLayout(layout.layout, windows)
  const tools = [explorerId, inspectorId].filter(id => !!findLeafOfPanel(visible, id))
  const activeIndex = Math.max(0, tools.indexOf(compactTab))
  const compactMain: DockNode = tools.length ? {
    kind: 'split', id: 'game-compact', direction: 'v', ratio: .55, children: [
      leaf(viewportId), { kind: 'leaf', id: compactToolsId, panels: tools, activeIndex },
    ],
  } : leaf(viewportId)
  const compactOutputs = bottomIds.filter(id => !!findLeafOfPanel(visible, id))
  const compact: DockNode = compactOutputs.length ? {
    kind: 'split', id: compactStackId, direction: 'v', ratio: .68, children: [
      compactMain, { kind: 'leaf', id: compactOutputId, panels: compactOutputs,
        activeIndex: Math.max(0, compactOutputs.indexOf(compactOutput)) },
    ],
  } : compactMain
  const currentLayout = narrow ? compact : visible
  const mainLayout = currentLayout.kind === 'split' &&
    (currentLayout.id === compactStackId || currentLayout.id === mainAndOutputId) &&
    findLeafOfPanel(currentLayout.children[0], viewportId) ? currentLayout.children[0] : currentLayout

  /** Give Scene tools a fixed-width perimeter outside the editor panels, with
   * a full-width lower dock when the output split is present. */
  const wrapNode = (node: DockNode, content: ReactNode) => node === mainLayout && sceneTools
    ? <div className={styles.sceneDock}>
        <div className={styles.sceneDockPanels}>{content}</div>
        {sceneTools}
      </div>
    : content

  const registry = makeRegistry([
    { id: explorerId, title: 'Game Explorer', render: () => explorer, closable: !locked,
      openInWindow: locked ? undefined : () => windows.openWindow(panelCommands.get(explorerId)!) },
    { id: viewportId, title: 'Game Viewport', closable: false, render: () => <div ref={mountViewport} style={{ display: 'contents' }} /> },
    { id: inspectorId, title: 'Game Inspector', render: () => inspector, closable: !locked,
      openInWindow: locked ? undefined : () => windows.openWindow(panelCommands.get(inspectorId)!) },
    ...bottomTabs.map(tab => ({ ...tab, render: () => tab.id === libraryTab.id ? library : output[tab.id], closable: !locked,
      keepMounted: tab.id === libraryTab.id,
      openInWindow: locked ? undefined : () => windows.openWindow(panelCommands.get(tab.id)!) })),
  ])
  return <div ref={container} className={styles.dockWorkbench} data-compact={narrow || undefined}>
    <DockDragProvider theme="model3d" onDrop={(id, target, edge) => {
      if (!narrow && !locked) layout.dispatchDrop(id, target, edge)
    }}>
      <DockLayout node={currentLayout} registry={registry} theme="model3d" wrapNode={wrapNode}
        onTabSelect={(id, panel) => {
          if (id === compactToolsId) setCompactTab(panel)
          else if (id === compactOutputId) setCompactOutput(bottomIds.find(outputId => outputId === panel) ?? compactOutput)
          else if (!locked || id !== findLeafOfPanel(visible, viewportId)?.id) layout.dispatchTab(id, panel)
        }}
        onClosePanel={locked ? undefined : layout.dispatchClosePanel}
        onResize={narrow || locked ? () => {} : layout.dispatchResize}
        onCollapse={narrow || locked ? undefined : layout.dispatchCollapse} />
      {viewportHost && createPortal(viewport, viewportHost)}
    </DockDragProvider>
    <DockPanelWindowPortals panels={windows} registry={registry} onDock={dock.restorePanel} />
  </div>
}
