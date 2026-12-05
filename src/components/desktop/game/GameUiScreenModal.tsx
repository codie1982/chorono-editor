'use client'

import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { PanelOwnerDocument } from '@/components/ui/panelOwnerDocument'

export interface GameUiScreenModalHost {
  opener?: HTMLElement
  workspace: RefObject<HTMLElement>
  getLibraryOpener?(): HTMLElement | undefined
  onClose(): void
}

/** Host a screen dialog in its invoking dock's window and restore the live library control on close. */
export function GameUiScreenModal({ opener, workspace, getLibraryOpener, onClose, children }: GameUiScreenModalHost & {
  children(close: () => void): ReactNode
}) {
  const [detachedClosed, setDetachedClosed] = useState(false)
  const owner = opener?.ownerDocument
  const detached = !detachedClosed && owner && typeof document !== 'undefined' && owner !== document ? owner.defaultView : undefined
  useEffect(() => {
    if (!detached || detached.closed) return
    const returnToWorkspace = () => setDetachedClosed(true)
    detached.addEventListener('pagehide', returnToWorkspace, { once: true })
    return () => detached.removeEventListener('pagehide', returnToWorkspace)
  }, [detached])

  const content = children(() => {
    onClose()
    const destination = detached && !detached.closed ? detached : workspace.current?.ownerDocument.defaultView
    destination?.requestAnimationFrame(() => {
      for (const control of [getLibraryOpener?.(), opener, workspace.current]) {
        if (!control?.isConnected || control.matches(':disabled') || !control.ownerDocument.defaultView || control.ownerDocument.defaultView.closed) continue
        if (control.ownerDocument !== destination.document) control.ownerDocument.defaultView.focus()
        control.focus({ preventScroll: true })
        if (control.ownerDocument.activeElement === control) return
      }
    })
  })
  return detached && !detached.closed && owner
    ? createPortal(<PanelOwnerDocument.Provider value={owner}>{content}</PanelOwnerDocument.Provider>, owner.body)
    : content
}
