/** View-local 3D modes. Their shortcuts are scoped to the focused model
 * viewport. */
export type ModelNavigationTool = 'pan' | 'orbit' | 'dolly'
export type ModelViewportTool = 'select' | 'move' | 'rotate' | 'scale' | ModelNavigationTool

export const MODEL_VIEWPORT_TOOLS: readonly { id: ModelViewportTool; label: string; key: string; shift?: true; gesture?: string }[] = [
  { id: 'select', label: 'Select', key: 'V' },
  { id: 'move', label: 'Move', key: 'W' },
  { id: 'rotate', label: 'Rotate', key: 'E' },
  { id: 'scale', label: 'Scale', key: 'S' },
  { id: 'pan', label: 'Pan', key: 'H', gesture: 'Shift + drag' },
  { id: 'orbit', label: 'Orbit', key: 'O', gesture: '⌘ + drag' },
  { id: 'dolly', label: 'Dolly', key: 'Z', shift: true, gesture: 'Drag up or down' },
]

/** Match the shortcut's Shift state as well as its case-insensitive key. */
export function modelViewportToolForKey(key: string, shift = false): ModelViewportTool | undefined {
  return MODEL_VIEWPORT_TOOLS.find(tool => tool.key.toLowerCase() === key.toLowerCase() && !!tool.shift === shift)?.id
}

/** Format the shared keyboard binding for menu, tooltip and ARIA surfaces. */
export function modelViewportToolShortcut(tool: (typeof MODEL_VIEWPORT_TOOLS)[number]): string {
  return tool.shift ? `Shift+${tool.key}` : tool.key
}

/** Distinguish camera modes that temporarily replace the editing tool. */
export function isModelNavigationTool(tool: ModelViewportTool): tool is ModelNavigationTool {
  return tool === 'pan' || tool === 'orbit' || tool === 'dolly'
}

/** Resolve the primary-button drag before selection and source handlers can
 * claim it. The live Shift+Z chord is more specific than Shift or Cmd alone.
 * Middle/right chords stay with the existing inspection pointer resolver. */
export function modelPrimaryNavigation(
  { button, metaKey, shiftKey }: { button: number; metaKey: boolean; shiftKey: boolean },
  tool: ModelViewportTool, dollyKeyHeld: boolean,
): ModelNavigationTool | undefined {
  if (button !== 0) return
  if (dollyKeyHeld && shiftKey) return 'dolly'
  if (metaKey) return 'orbit'
  if (shiftKey) return 'pan'
  if (isModelNavigationTool(tool)) return tool
}
