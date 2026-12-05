'use client'

import { useCallback, useEffect, useState } from 'react'
import { decodeModelViewportDefaults, MODEL_VIEWPORT_DEFAULTS_KEY, type ModelViewportProfile } from './modelViewportPreferences'

/** Keep reusable 3D pane defaults outside source history. Metadata changes
 * reach every pane in the detail session and are stored independently of the
 * user's workspace-specific overrides. Unavailable storage is non-fatal. */
export function useModelViewportDefaults() {
  const [defaults, setDefaults] = useState<ModelViewportProfile>(() => {
    try { return decodeModelViewportDefaults(localStorage.getItem(MODEL_VIEWPORT_DEFAULTS_KEY)) }
    catch { return {} }
  })
  useEffect(() => {
    try { localStorage.setItem(MODEL_VIEWPORT_DEFAULTS_KEY, JSON.stringify(defaults)) }
    catch { /* Settings are still usable in memory. */ }
  }, [defaults])
  const update = useCallback((patch: ModelViewportProfile) => setDefaults(current => ({ ...current, ...patch })), [])
  return { defaults, update }
}
