/** Profile-level 3D cursor display. Screen effects and target markers are
 * editor-only and remain independent of snapping and source transactions. */
export interface ModelCursorPreferences {
  contextual: boolean
  size: number
  highlight: boolean
  snapMarks: boolean
  crosshair: boolean
}

export const defaultModelCursor: Readonly<ModelCursorPreferences> = Object.freeze({
  contextual: true, size: 24, highlight: true, snapMarks: true, crosshair: false,
})
export const modelCursorSize = { min: 16, max: 40 } as const

/** Validate saved profile fields independently, preserving false toggles. */
export function readModelCursorPreferences(raw: unknown): ModelCursorPreferences | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const input = raw as Partial<ModelCursorPreferences>, result = { ...defaultModelCursor }
  for (const key of ['contextual', 'highlight', 'snapMarks', 'crosshair'] as const) {
    if (typeof input[key] === 'boolean') result[key] = input[key]
  }
  if (typeof input.size === 'number' && Number.isInteger(input.size) && input.size >= modelCursorSize.min && input.size <= modelCursorSize.max) result.size = input.size
  return result
}
