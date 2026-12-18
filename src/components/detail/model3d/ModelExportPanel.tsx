'use client'

import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { DockPanelWindowPortals, useDockPanelWindows } from '@/components/desktop/DockPanelWindows'
import { ExportPanelSlot } from '@/components/export/DesktopExportPanel'
import { PanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import type { PanelDefinition } from '@/components/dock/registry'

const panel: PanelDefinition = { id:'export3d',title:'3D Export',keepMounted:true,render:()=>null }

/** Scope the one native window to this mounted 3D editor. The dock and window
 * borrow a stable container so moving a running delivery keeps its form alive. */
export function useModelExportPanel(enabled:boolean) {
  const windows = useDockPanelWindows('model',enabled)
  const [surface] = useState(()=>{
    if (typeof document === 'undefined') return null
    const element = document.createElement('div')
    element.className = 'flex h-full min-h-0 min-w-0 flex-col'
    return element
  })
  const detached = windows.openWindows.find(entry=>entry.id===panel.id)
  return {
    detached: !!detached,
    open: () => windows.openWindow(panel),
    close: () => windows.closeWindow(panel.id),
    dock: <ExportPanelSlot surface={surface} />,
    render(children:ReactNode, onDock:()=>void, onDetach:()=>void) {
      if (!surface) return null
      const registry = new Map([[panel.id,{...panel,render:()=> <ExportPanelSlot surface={surface} />}]])
      return <>
        <DockPanelWindowPortals panels={windows} registry={registry} onDock={onDock} />
        {createPortal(<PanelOwnerDocument.Provider value={detached?.body.ownerDocument ?? document}>
          {!detached && <header className="desktop-surface flex items-center justify-between gap-2 border-b px-3 py-1 text-xs">
            3D Export
            <button type="button" className="desktop-menu-trigger" onClick={()=>{ if(windows.openWindow(panel)) onDetach() }}>Open in window</button>
          </header>}
          {children}
        </PanelOwnerDocument.Provider>,surface)}
      </>
    },
  }
}
