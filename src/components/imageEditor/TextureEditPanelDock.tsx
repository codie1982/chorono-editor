'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import DockLayout from '@/components/dock/DockLayout'
import { DockDragProvider } from '@/components/dock/dragContext'
import { findLeafOfPanel } from '@/components/dock/layoutOps'
import { makeRegistry } from '@/components/dock/registry'
import type { DockNode } from '@/components/dock/types'
import { useDockLayout } from '@/components/dock/useDockLayout'
import { DockPanelWindowPortals, dockedPanelLayout, useDockPanelWindows } from '@/components/desktop/DockPanelWindows'
import { isDesktopEditor } from '@/components/desktop/desktopEnvironment'
import styles from './imageEditor.module.css'

const PREVIEW = 'texture-3d-preview'
const PAINT = 'texture-image-viewport'
const INSPECTOR = 'texture-image-inspector'
const panels = [PREVIEW, PAINT, INSPECTOR]
const required = [PAINT, INSPECTOR]

/** Start with the three bound surfaces visible. Closing the native preview
 * returns it to its saved leaf without changing the authored image draft. */
function defaultTextureEditDock(): DockNode {
  return {
    kind: 'split', id: 'texture-inspector-split', direction: 'h', ratio: .78,
    children: [{
      kind: 'split', id: 'texture-canvas-split', direction: 'h', ratio: .47,
      children: [
        { kind: 'leaf', id: 'texture-preview-leaf', panels: [PREVIEW], activeIndex: 0 },
        { kind: 'leaf', id: 'texture-paint-leaf', panels: [PAINT], activeIndex: 0 },
      ],
    }, { kind: 'leaf', id: 'texture-inspector-leaf', panels: [INSPECTOR], activeIndex: 0 }],
  }
}

/** Fold the default canvas pair vertically in narrow windows. The persisted
 * tree, leaf identities and placement of any user-created splits stay intact. */
function fitTextureEditDock(node: DockNode): DockNode {
  if (node.kind === 'leaf') return node
  return { ...node,
    ...(node.id === 'texture-canvas-split' ? { direction: 'v' as const } : {}),
    children: [fitTextureEditDock(node.children[0]), fitTextureEditDock(node.children[1])],
  }
}

/** Present one bound image draft through docked or native panel bodies. Draft,
 * preview sampling and camera ownership stay with the calling editor. */
export function TextureEditPanelDock({ paint, inspector, preview, blocked, inspectorRequest }: {
  paint: ReactNode
  inspector: ReactNode
  preview: ReactNode
  blocked: boolean
  inspectorRequest: number
}) {
  const host = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  const dock = useDockLayout(panels, { storageKey: 'chorono.textureEditDock.v1', createDefault: defaultTextureEditDock, requiredPanelIds: required })
  const windows = useDockPanelWindows('texture-edit', isDesktopEditor())
  useEffect(() => {
    const element = host.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 920))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const registry = makeRegistry([
    {
      id: PREVIEW, title: '3D Preview', openInWindow: windows.enabled && !blocked ? () => windows.openWindow(registry.get(PREVIEW)!) : undefined,
      render: () => <div className={styles.boundPreview} ref={element => { if (element) element.inert = blocked }}
        aria-disabled={blocked || undefined}>{preview}</div>,
    },
    { id: PAINT, title: 'Image viewport', closable: false, render: () => paint },
    { id: INSPECTOR, title: 'Inspector', closable: false, render: () => inspector },
  ])
  useEffect(() => {
    if (!inspectorRequest) return
    const leaf = findLeafOfPanel(dock.layout, INSPECTOR)
    if (!leaf || leaf.panels[leaf.activeIndex] === INSPECTOR && !leaf.collapsed) return
    if (leaf.collapsed) dock.dispatchCollapse(leaf.id, false)
    dock.dispatchTab(leaf.id, INSPECTOR)
  // Only an explicit request opens the inspector.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectorRequest])
  const visible = dockedPanelLayout(dock.layout, windows)
  const isPreviewClosed = !findLeafOfPanel(dock.layout, PREVIEW)
  const dockPreviewAsTab = (target: string) => {
    const leaf = findLeafOfPanel(dock.layout, target)
    if (!leaf) return
    windows.closeWindow(PREVIEW)
    if (leaf.collapsed) dock.dispatchCollapse(leaf.id, false)
    if (findLeafOfPanel(dock.layout, PREVIEW)?.id === leaf.id) dock.dispatchTab(leaf.id, PREVIEW)
    else dock.dispatchDrop(PREVIEW, leaf.id, 'center')
  }
  return <div className={styles.texturePanelDock} ref={host}>
    {isPreviewClosed && <button type="button" className={styles.restoreTexturePanel} disabled={blocked}
      onClick={() => dock.dispatchRestorePanel(PREVIEW, PAINT)}>Show 3D Preview</button>}
    <DockPanelWindowPortals panels={windows} registry={registry} disabled={blocked} onDock={id => {
      const home = findLeafOfPanel(dock.layout, id)
      if (!home) dock.dispatchRestorePanel(id, PAINT)
      else {
        if (home.collapsed) dock.dispatchCollapse(home.id, false)
        dock.dispatchTab(home.id, id)
      }
    }}
      extraActions={id => id === PREVIEW && <select aria-label="Dock 3D Preview as tab" value="" disabled={blocked}
        onChange={event => dockPreviewAsTab(event.target.value)}>
        <option value="" disabled>Dock as tab…</option>
        <option value={PAINT}>Image viewport</option>
        <option value={INSPECTOR}>Inspector</option>
      </select>} />
    <DockDragProvider theme="model3d" onDrop={(id, leafId, edge) => { if (!blocked) dock.dispatchDrop(id, leafId, edge) }}>
      <DockLayout node={compact ? fitTextureEditDock(visible) : visible} registry={registry} theme="model3d"
        onTabSelect={dock.dispatchTab}
        onClosePanel={id => { if (!blocked) dock.dispatchClosePanel(id) }}
        onResize={dock.dispatchResize} onCollapse={dock.dispatchCollapse} />
    </DockDragProvider>
  </div>
}
