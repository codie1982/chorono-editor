import type { PolySelectionMode } from './editSelection'

/** Component modes in modeling shortcut order. Object Mode has no component shortcut. */
export const meshModeShortcuts = [
  { mode: 'vertex', label: 'Vertex', key: '1' },
  { mode: 'edge', label: 'Edge', key: '2' },
  { mode: 'polygon', label: 'Face', key: '3' },
  { mode: 'border', label: 'Border', key: '4' },
  { mode: 'element', label: 'Element', key: '5' },
] as const satisfies readonly { mode: PolySelectionMode; label: string; key: string }[]
