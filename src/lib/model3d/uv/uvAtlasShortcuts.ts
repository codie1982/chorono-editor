import type { ShortcutDefinition } from '../../shortcuts/ShortcutDefinition'

const actions = {
  point: ['1', 'Vertex selection'],
  edge: ['2', 'Edge selection'],
  face: ['3', 'Face selection'],
  island: ['4', 'Island selection'],
  select: ['v', 'Select UVs'],
  box: ['b', 'Box select UVs'],
  move: ['w', 'Move UVs'],
  rotate: ['e', 'Rotate UVs'],
  scale: ['r', 'Scale UVs'],
  clear: ['escape', 'Clear UV selection'],
  pin: ['p', 'Pin selected UVs'],
  unpin: ['p', 'Unpin selected UVs', true],
  live: ['l', 'Live Unwrap'],
  cut: ['c', 'Cut UV'],
  stitch: ['s', 'Preview Stitch'],
  weld: ['s', 'Preview Weld', true],
  display: ['g', 'UV display options'],
  textures: ['t', 'Show or hide UV textures'],
} as const

export type UvAtlasShortcut = keyof typeof actions

/** Use one scoped action ID for shortcut reference, button hints and execution. */
export function uvAtlasShortcutId(action: UvAtlasShortcut) { return `modelUv.${action}` }

export const modelUvShortcutDefinitions: ShortcutDefinition[] =
  (Object.keys(actions) as UvAtlasShortcut[]).map(action => {
    const [key, label, shift] = actions[action]
    return { id: uvAtlasShortcutId(action), label, contexts: ['modelUv'], binding: { type: 'keyboard', key, shift } }
  })
