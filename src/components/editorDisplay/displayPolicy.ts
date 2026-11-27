/** Editor requirements are CSS viewport pixels, not hardware resolution or
 * user-agent/device names. A tablet with a fine pointer can qualify; a large
 * touch-only screen cannot yet use the desktop context-menu/handle workflow. */
export const EDITOR_DISPLAY = { minWidth: 1280, minHeight: 720 } as const
export const DESKTOP_EDITOR_DISPLAY = { minWidth: 820, minHeight: 560 } as const
export interface EditorDisplaySnapshot { width: number; height: number; finePointer: boolean }
export type EditorDisplayState = 'supported' | 'too-small' | 'pointer-required'

/** Pure capability policy in CSS pixels. Select the smaller minimum only
 * for the desktop shell with its compact dock and separate tool rail. */
export function editorDisplayState(snapshot: EditorDisplaySnapshot, desktop = false): EditorDisplayState {
  const { minWidth, minHeight } = desktop ? DESKTOP_EDITOR_DISPLAY : EDITOR_DISPLAY
  if (!Number.isFinite(snapshot.width) || !Number.isFinite(snapshot.height)
    || snapshot.width < minWidth || snapshot.height < minHeight) return 'too-small'
  return snapshot.finePointer ? 'supported' : 'pointer-required'
}
