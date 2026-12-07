'use client'

import { useEffect, useState } from 'react'

const CANVAS_VIEW_DEFAULTS = { rulers: true, guides: true, selectionGaps: true, measurementGuides: false }

/** Own the visible 2D overlays independently from source-owned guide geometry. */
export function useCanvasViewPreferences({ persist = false }: { persist?: boolean } = {}) {
  return useViewportOverlayPreferences(CANVAS_VIEW_DEFAULTS, persist ? 'chorono.desktop.canvas-overlays.v1' : undefined)
}

export type CanvasViewPreferences = ReturnType<typeof useCanvasViewPreferences>

/** Own one workspace's boolean overlays. Read only the declared keys from
 * browser storage after mount. A missing key keeps preferences session-local. */
export function useViewportOverlayPreferences<Key extends string>(defaults: Record<Key, boolean>, storageKey?: string) {
  const [values, setValues] = useState(defaults)
  const [hydratedKey, setHydratedKey] = useState<string>()
  useEffect(() => {
    if (storageKey) {
      try {
        const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null')
        const keys = Object.keys(defaults) as Key[]
        const next = { ...defaults }
        for (const key of keys) if (typeof saved?.[key] === 'boolean') next[key] = saved[key]
        setValues(next)
      } catch { setValues(defaults) }
    }
    setHydratedKey(storageKey)
  }, [defaults, storageKey])
  useEffect(() => {
    if (storageKey && hydratedKey === storageKey) {
      try { window.localStorage.setItem(storageKey, JSON.stringify(values)) }
      catch { /* Keep current viewport preferences in memory. */ }
    }
  }, [hydratedKey, storageKey, values])
  return {
    values, defaults,
    set(key: Key, value: boolean) { setValues(current => current[key] === value ? current : { ...current, [key]: value }) },
  }
}
