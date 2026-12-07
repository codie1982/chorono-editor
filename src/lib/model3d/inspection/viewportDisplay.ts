/** Display choices for one inspected viewport. These values are browser-local
 * editor preferences and do not enter the authored scene or export contract. */
export const modelViewportDisplays = {
  material: 'Material',
  shaded: 'Shaded',
  'edged-faces': 'Edged Faces',
  wireframe: 'Wireframe',
  realtime: 'GPU Realtime',
} as const
export type ModelViewportDisplay = keyof typeof modelViewportDisplays
export type UtilityViewportDisplay = Exclude<ModelViewportDisplay, 'material' | 'realtime'>

/** Characterize the editor-only modes that substitute material for one draw. */
export function utilityViewportDisplay(value?: ModelViewportDisplay): value is UtilityViewportDisplay {
  return value === 'shaded' || value === 'edged-faces' || value === 'wireframe'
}

/** Decode stored or control values without interpreting arbitrary object keys. */
export function readViewportDisplay(value: unknown): ModelViewportDisplay | undefined {
  if (typeof value === 'string' && Object.hasOwn(modelViewportDisplays, value)) return value as ModelViewportDisplay
}
