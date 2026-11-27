'use client'

import { createContext, useContext } from 'react'

/** Detached panels use a native child document for DOM overlays and events. */
export const PanelOwnerDocument = createContext<Document | null>(null)

/** Use the regular page document for docked panels and return null during SSR. */
export function usePanelOwnerDocument(): Document | null {
  return useContext(PanelOwnerDocument) ?? (typeof document === 'undefined' ? null : document)
}
