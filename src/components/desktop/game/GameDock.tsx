'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import DockLayout from '@/components/dock/DockLayout'
import { DockDragProvider } from '@/components/dock/dragContext'
import { findLeafOfPanel } from '@/components/dock/layoutOps'
import { makeRegistry } from '@/components/dock/registry'
import type { DockLeaf, DockNode } from '@/components/dock/types'
import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { useDockLayout } from '@/components/dock/useDockLayout'
import { DockPanelWindowPortals, dockedPanelLayout, dockWindowSections, useDockPanelWindows } from '../DockPanelWindows'
import styles from './gameWorkspace.module.css'

const viewportId = 'game-viewport'
const explorerId = 'game-explorer'
const inspectorId = 'game-inspector'
const compactToolsId = 'game-compact-tools'
const compactOutputId = 'game-compact-output'
const outputTabs = [
  { id: 'game-timeline', title: 'Timeline' },
  { id: 'game-console', title: 'Console' },
  { id: 'game-asset-details', title: 'Asset Details' },
  { id: 'game-build-output', title: 'Build Output' },
] as const
export type GameOutputTab = (typeof outputTabs)[number]['id']
const outputIds = outputTabs.map(tab => tab.id)
const panelIds = [explorerId, viewportId, inspectorId, ...outputIds]
const requiredPanels = [viewportId]
export type GameCreateAction = 'setup' | 'settings' | 'level' | 'empty' | 'player' | 'wall' | 'sensor'
export type GameEntityCreateAction = Exclude<GameCreateAction, 'setup' | 'settings' | 'level'>

const panelCommands = makeRegistry([
  { id: explorerId, title: 'Game Explorer', render: () => null },
  { id: viewportId, title: 'Game Viewport', closable: false, render: () => null },
  { id: inspectorId, title: 'Game Inspector', render: () => null },
  ...outputTabs.map(tab => ({ ...tab, render: () => null })),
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
function withOutputDock(main: DockNode): DockNode {
  return { kind: 'split', id: 'game-main-and-output', direction: 'v', ratio: .76, children: [
    main, { kind: 'leaf', id: 'game-output-leaf', panels: [...outputIds], activeIndex: 0 },
  ] }
}

/** Add the lower dock once to an existing Game layout while keeping its splits. */
function migrateGameLayout(layout: DockNode): DockNode {
  const key = 'chorono.gameDock.outputAdded.v1'
  if (window.localStorage.getItem(key)) return layout
  window.localStorage.setItem(key, 'true')
  return outputIds.some(id => findLeafOfPanel(layout, id)) ? layout : withOutputDock(layout)
}

/** Give the shell's Window menu and Game workbench one layout and popout owner. */
export function useGameDock(enabled: boolean, locked = false, hasLevel = false) {
  const layout = useDockLayout(panelIds, {
    enabled, storageKey: 'chorono.gameDockLayout.v1', createDefault: defaultGameLayout, requiredPanelIds: requiredPanels,
    migrateSaved: migrateGameLayout,
  })
  const windows = useDockPanelWindows('game', enabled && hasLevel)
  const requestCreate = useRef<((action: GameCreateAction) => void) | null>(null)
  const windowSections = dockWindowSections({
    layout: layout.layout, registry: panelCommands, panels: windows, required: requiredPanels,
    show: layout.dispatchRestorePanel, hide: layout.dispatchClosePanel, reset: layout.resetLayout,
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
    layout, windows, locked, requestCreate, createSections, gameSections,
    windowSections: !hasLevel ? [] : locked ? windowSections.map(section => ({
      ...section, items: section.items.map(item => ({ ...item, disabled: true })),
    })) : windowSections,
  }
}

type GameDock = ReturnType<typeof useGameDock>

/** Render the shared dock and windows. At narrow zoom, keep the viewport above
 * a tabbed Explorer/Inspector region while retaining the saved wide layout.
 */
export function GameDockLayout({ dock, explorer, viewport, inspector, output }: {
  dock: GameDock; explorer: ReactNode; viewport: ReactNode; inspector: ReactNode; output: Record<GameOutputTab, ReactNode>
}) {
  const container = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  const [compactTab, setCompactTab] = useState(explorerId)
  const [compactOutput, setCompactOutput] = useState<GameOutputTab>(outputIds[0])
  useEffect(() => {
    if (!container.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 700))
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [])

  const { layout, windows, locked } = dock
  const visible = dockedPanelLayout(layout.layout, windows)
  const tools = [explorerId, inspectorId].filter(id => !!findLeafOfPanel(visible, id))
  const activeIndex = Math.max(0, tools.indexOf(compactTab))
  const compactMain: DockNode = tools.length ? {
    kind: 'split', id: 'game-compact', direction: 'v', ratio: .55, children: [
      leaf(viewportId), { kind: 'leaf', id: compactToolsId, panels: tools, activeIndex },
    ],
  } : leaf(viewportId)
  const compactOutputs = outputIds.filter(id => !!findLeafOfPanel(visible, id))
  const compact: DockNode = compactOutputs.length ? {
    kind: 'split', id: 'game-compact-stack', direction: 'v', ratio: .77, children: [
      compactMain, { kind: 'leaf', id: compactOutputId, panels: compactOutputs,
        activeIndex: Math.max(0, compactOutputs.indexOf(compactOutput)) },
    ],
  } : compactMain

  const registry = makeRegistry([
    { id: explorerId, title: 'Game Explorer', render: () => explorer, closable: !locked,
      openInWindow: locked ? undefined : () => windows.openWindow(panelCommands.get(explorerId)!) },
    { id: viewportId, title: 'Game Viewport', closable: false, render: () => viewport },
    { id: inspectorId, title: 'Game Inspector', render: () => inspector, closable: !locked,
      openInWindow: locked ? undefined : () => windows.openWindow(panelCommands.get(inspectorId)!) },
    ...outputTabs.map(tab => ({ ...tab, render: () => output[tab.id], closable: !locked,
      openInWindow: locked ? undefined : () => windows.openWindow(panelCommands.get(tab.id)!) })),
  ])
  return <div ref={container} className={styles.dockWorkbench} data-compact={narrow || undefined}>
    <DockDragProvider theme="model3d" onDrop={(id, target, edge) => {
      if (!narrow && !locked) layout.dispatchDrop(id, target, edge)
    }}>
      <DockLayout node={narrow ? compact : visible} registry={registry} theme="model3d"
        onTabSelect={(id, panel) => {
          if (id === compactToolsId) setCompactTab(panel)
          else if (id === compactOutputId) setCompactOutput(outputIds.find(outputId => outputId === panel) ?? compactOutput)
          else if (!locked || id !== findLeafOfPanel(visible, viewportId)?.id) layout.dispatchTab(id, panel)
        }}
        onClosePanel={locked ? undefined : layout.dispatchClosePanel}
        onResize={narrow || locked ? () => {} : layout.dispatchResize}
        onCollapse={narrow || locked ? undefined : layout.dispatchCollapse} />
    </DockDragProvider>
    <DockPanelWindowPortals panels={windows} registry={registry} onDock={layout.dispatchRestorePanel} />
  </div>
}
