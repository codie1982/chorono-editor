import type { ChronoScene } from '../../types'

/** Identify a scene's shared source envelope without loading editor validators.
 * Complete recognition includes the arrays consumed by playback and editor hooks.
 * Deep authoring validation belongs to the source-file converter. */
export function isChoronoScene(value: unknown, complete = false): value is ChronoScene {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const scene = value as Record<string, unknown>
  if (typeof scene.formatVersion !== 'string' || !scene.formatVersion.startsWith('1.') || !Array.isArray(scene.layers)
    || !scene.composition || typeof scene.composition !== 'object' || Array.isArray(scene.composition)) return false
  return !complete || ['assets', 'timelines', 'parameters', 'bindings', 'triggers'].every(key => Array.isArray(scene[key]))
}
