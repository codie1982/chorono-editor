'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { findLeafOfPanel, removePanel } from '@/components/dock/layoutOps'
import type { PanelDefinition, PanelRegistry } from '@/components/dock/registry'
import type { DockNode } from '@/components/dock/types'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'

interface PanelWindow { scope: string; id: string; child: Window; body: HTMLElement }

/** Own native windows for one workbench. Render portals keep the current React
 * providers and scene commands. Closing or leaving its workspace discards the
 * window, while the persisted dock tree remains the panel's home. */
export function useDockPanelWindows(scope: string, enabled: boolean) {
  const windows = useRef(new Map<string, PanelWindow>())
  const [openWindows, setOpenWindows] = useState<readonly PanelWindow[]>([])
  const [error, setError] = useState('')
  const sync = useCallback(() => setOpenWindows(Array.from(windows.current.values())), [])

  const closeWindow = useCallback((id: string) => {
    const entry = windows.current.get(id)
    if (!entry) return
    windows.current.delete(id)
    entry.child.close()
    sync()
  }, [sync])

  const closeAll = useCallback(() => {
    const entries = Array.from(windows.current.values())
    windows.current.clear()
    entries.forEach(({ child }) => child.close())
    sync()
  }, [sync])

  useEffect(() => {
    setError('')
    return closeAll
  }, [enabled, scope, closeAll])

  /** Open or focus a registered panel and report whether a window is available.
   * The optional callback observes an external window close. Owned close,
   * redocking and workspace teardown leave the caller's panel state alone. */
  const openWindow = useCallback((panel: PanelDefinition, onUserClose?: () => void): boolean => {
    if (!enabled) return false
    setError('')
    const current = windows.current.get(panel.id)
    if (current && !current.child.closed) {
      current.child.document.title = `${panel.title} · Chorono Editor`
      current.child.focus()
      return true
    }
    const child = window.open('about:blank', `chorono-panel-${scope}-${panel.id}`)
    if (!child) { setError(`Could not open ${panel.title} in a window.`); return false }
    const doc = child.document
    doc.title = `${panel.title} · Chorono Editor`
    doc.documentElement.lang = document.documentElement.lang
    doc.documentElement.className = document.documentElement.className
    const base = doc.createElement('base')
    base.href = document.baseURI
    doc.head.append(base)
    document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style').forEach(style => {
      doc.head.append(doc.importNode(style, true))
    })
    doc.body.className = document.body.className
    doc.body.setAttribute('data-desktop-ui', '')
    doc.body.classList.add('desktop-shell')
    const entry = { scope, id: panel.id, child, body: doc.body }
    windows.current.set(panel.id, entry)
    child.addEventListener('pagehide', () => {
      if (windows.current.get(panel.id) !== entry) return
      windows.current.delete(panel.id)
      sync()
      onUserClose?.()
    }, { once: true })
    sync()
    child.focus()
    return true
  }, [enabled, scope, sync])

  const activeWindows = useMemo(() => enabled ? openWindows.filter(entry => entry.scope === scope) : [], [enabled, openWindows, scope])
  return { enabled, error, openWindows: activeWindows, openWindow, closeWindow, closeAll }
}

type PanelWindows = ReturnType<typeof useDockPanelWindows>

/** Derive the visible tree from the saved layout, retaining the original
 * dock location and split size for each detached panel. */
export function dockedPanelLayout(layout: DockNode, panels: PanelWindows): DockNode {
  return panels.openWindows.reduce((tree, { id }) => findLeafOfPanel(tree, id) ? removePanel(tree, id) : tree, layout)
}

/** Bind Window commands to the same registry and tree used by drag and tabs. */
export function dockWindowSections({ layout, registry, panels, show, hide, reset, animation, required = [], allowRequiredWindows = false }: {
  layout: DockNode; registry: PanelRegistry; panels: PanelWindows
  show(id: string): void; hide(id: string): void; reset(): void; animation?(): void; required?: readonly string[]; allowRequiredWindows?: boolean
}): ToolbarMenuSection[] {
  const panelGroups = new Map<string, ToolbarMenuSection['items'][number][]>()
  const timing = new Set(['timeline', 'curveEditor', 'dopeSheet', 'motionKeys', 'curveModifiers', 'motionBinding'])
  const resources = new Set(['assets', 'particles', 'particleGraph', 'physicsSimulations', 'destruction', 'jobsBake', 'resourceMonitor', 'runtimePreview', 'modelPreview', 'player'])
  const windows: ToolbarMenuSection['items'][number][] = []
  registry.forEach(panel => {
    const essential = required.includes(panel.id)
    if (essential && !allowRequiredWindows) return
    const detached = panels.openWindows.some(({ id }) => id === panel.id)
    const present = !!findLeafOfPanel(layout, panel.id)
    if (!essential) {
      const category = !animation ? 'Panels' : timing.has(panel.id) ? 'Animation panels' : resources.has(panel.id) ? 'Preview, assets and simulation' : 'Editing and scene panels'
      const group = panelGroups.get(category) ?? []
      panelGroups.set(category, group)
      group.push({
        icon: <WelcomeIcon name="panel" size={15} />,
        kind: 'action', id: panel.id, label: panel.title, checked: present || detached,
        onSelect: () => {
          if (detached) panels.closeWindow(panel.id)
          if (present || detached) hide(panel.id)
          else show(panel.id)
        },
      })
    }
    if (detached) windows.push({ kind: 'action', id: 'focus:' + panel.id, label: `Focus ${panel.title} Window`, onSelect: () => panels.openWindow(panel) })
    if (panels.enabled) windows.push({
      icon: <WelcomeIcon name="viewport" size={15} />,
      kind: 'action', id: 'window:' + panel.id, label: detached ? `Dock ${panel.title}` : `Open ${panel.title} in Window`,
      onSelect: () => {
        if (detached) { panels.closeWindow(panel.id); show(panel.id) }
        else panels.openWindow(panel, present ? undefined : () => show(panel.id))
      },
    })
  })
  return [
    { label: 'Layouts', items: [
      ...(animation ? [{ kind: 'action' as const, label: 'Animation Layout', icon: <WelcomeIcon name="film" size={15} />,
        onSelect: () => { panels.closeAll(); animation() } }] : []),
      { kind: 'action', label: 'Reset Panel Layout', icon: <WelcomeIcon name="refresh" size={15} />,
        onSelect: () => { panels.closeAll(); reset() } },
    ] },
    ...Array.from(panelGroups, ([label, items]) => ({ label, items, collapsible: true })),
    { label: 'Panel Windows', items: windows, collapsible: true },
  ]
}

/** Mount each registered panel once in its native window. Use the panel's
 * owner document for menus and dismiss listeners. */
export function DockPanelWindowPortals({ panels, registry, onDock, disabled, extraActions }: {
  panels: PanelWindows; registry: PanelRegistry; onDock(id: string): void
  disabled?: boolean; extraActions?(id: string): ReactNode
}) {
  return <>{panels.error && <p className="desktop-window-error" role="alert">{panels.error}</p>}
    {panels.openWindows.map(({ id, body }) => {
      const panel = registry.get(id)
      return panel && createPortal(
        <PanelOwnerDocument.Provider value={body.ownerDocument}>
          <section className="flex h-dvh min-h-0 flex-col overflow-hidden" aria-label={panel.title} data-panel={id}>
            <header className="desktop-surface flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1">
              <h1 className="truncate text-sm font-semibold">{panel.title}</h1>
              <div className="flex shrink-0 items-center gap-2">
                {extraActions?.(id)}
                <button type="button" className="desktop-menu-trigger" disabled={disabled}
                  onClick={() => { panels.closeWindow(id); onDock(id) }}>Dock panel</button>
              </div>
            </header>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{panel.render()}</div>
          </section>
        </PanelOwnerDocument.Provider>, body, id)
    })}
  </>
}
