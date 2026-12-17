import { DEFAULT_VIEWPORT_GRAPHICS, type ModelViewportGraphics } from '@/lib/model3d/inspection/types'

/** This device's viewport profile is independent of the open project and its panes. */
export const VIEWPORT_GRAPHICS_KEY = 'chorono.modelViewport.graphics.v1'

/** Read a snapshot for a new pane or the preferences dialog. Validate the
 * two hints independently and tolerate unavailable or malformed storage. */
export function readViewportGraphics(): ModelViewportGraphics {
  try {
    const stored = JSON.parse(localStorage.getItem(VIEWPORT_GRAPHICS_KEY) ?? 'null')
    const power = stored?.powerPreference
    return {
      powerPreference: power === 'default' || power === 'low-power' || power === 'high-performance'
        ? power : DEFAULT_VIEWPORT_GRAPHICS.powerPreference,
      antialias: typeof stored?.antialias === 'boolean' ? stored.antialias : DEFAULT_VIEWPORT_GRAPHICS.antialias,
    }
  } catch { return DEFAULT_VIEWPORT_GRAPHICS }
}

/** Persist only user-selected WebGL hints. No adapter information is saved.
 * A false result leaves the dialog on its last confirmed settings. */
export function saveViewportGraphics({ powerPreference, antialias }: ModelViewportGraphics): boolean {
  try {
    localStorage.setItem(VIEWPORT_GRAPHICS_KEY, JSON.stringify({ powerPreference, antialias }))
    return true
  } catch { return false }
}
