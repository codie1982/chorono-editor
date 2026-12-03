/** The browser minimum uses CSS viewport pixels. The packaged editor counts
 * the native window area at up to 200% UI zoom. Fine pointer capability applies
 * to both profiles. */
export const EDITOR_DISPLAY = { minWidth: 1280, minHeight: 720 } as const
export const DESKTOP_EDITOR_DISPLAY = { minWidth: 820, minHeight: 560 } as const
export interface EditorDisplaySnapshot { width: number; height: number; finePointer: boolean; nativeZoom?: number }
export type EditorDisplayState = 'supported' | 'too-small' | 'pointer-required'

/** Measure CSS pixels for the browser or zoom-adjusted logical window pixels
 * for the packaged editor. Keep a usable content viewport above 200% zoom. */
export function editorDisplaySize(snapshot: EditorDisplaySnapshot, desktop: boolean): { width: number; height: number } {
  const zoom = snapshot.nativeZoom
  const scale = desktop && typeof zoom === 'number' && Number.isFinite(zoom) && zoom > 0 ? Math.min(2, zoom) : 1
  return { width: Math.round(snapshot.width * scale), height: Math.round(snapshot.height * scale) }
}

/** Compare the appropriate display measurement against the profile minimum. */
export function editorDisplayState(snapshot: EditorDisplaySnapshot, desktop = false): EditorDisplayState {
  const { minWidth, minHeight } = desktop ? DESKTOP_EDITOR_DISPLAY : EDITOR_DISPLAY
  const { width, height } = editorDisplaySize(snapshot, desktop)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < minWidth || height < minHeight) return 'too-small'
  return snapshot.finePointer ? 'supported' : 'pointer-required'
}
