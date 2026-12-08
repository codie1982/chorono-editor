import { isGameSourceId } from '../sourceValidation'
import type { GameModelLink } from '../types'

export const GAME_MODEL_DRAG_TYPE = 'application/x-chorono-game-model'

/** Validate the source key independently of the current Modeling revision. */
export function isGameModelLink(value: unknown): value is GameModelLink {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { sceneId, part } = value as GameModelLink
  return isGameSourceId(sceneId) && (part === undefined || !!part && isGameSourceId(part.id)
    && (part.kind === 'primitive' || part.kind === 'shape' || part.kind === 'instance'))
}

/** The full address stays unique across parts and documents. */
export function gameModelKey({ sceneId, part }: GameModelLink): string {
  return JSON.stringify(part ? [sceneId, part.kind, part.id] : [sceneId])
}

/** Reject malformed drag data before looking it up in the active project. */
export function readGameModelKey(token: string): GameModelLink | undefined {
  try {
    const values: unknown = JSON.parse(token)
    if (!Array.isArray(values) || (values.length !== 1 && values.length !== 3)) return
    const link = values.length === 1 ? { sceneId: values[0] } : { sceneId: values[0], part: { kind: values[1], id: values[2] } }
    return isGameModelLink(link) ? link : undefined
  } catch { return undefined }
}
