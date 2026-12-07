'use client'

import { useSnapSettings } from '@/app/hooks/useSnapSettings'
import { useViewportOverlayPreferences } from '@/components/canvas/controls/useCanvasViewPreferences'

const TEXTURE_OVERLAYS = { rulers: true, guides: true }

/** The raster viewport uses document pixels. A bound model texture's initial
 * grid can inherit the old shared record before storing its own preferences. */
export function useTextureViewSettings({ persist = true, model = false }: { persist?: boolean; model?: boolean } = {}) {
  const scope = model ? 'model-texture' : 'texture'
  const snap = useSnapSettings({ persist, persistSnap: true, storageKey: `chorono.${scope}-viewport-grid.v1`,
    legacyGridKey: model ? 'chorono.texture-viewport-grid.v1' : undefined })
  const overlay = useViewportOverlayPreferences(TEXTURE_OVERLAYS, persist ? `chorono.${scope}-overlays.v1` : undefined)
  return { snap, overlay }
}

export type TextureViewSettings = ReturnType<typeof useTextureViewSettings>
