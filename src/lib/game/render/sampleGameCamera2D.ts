import type { GameFrame } from '../runtime'
import type { GameCamera2D } from '../types'

/** Sample the camera's world XY center at the same alpha as the actors.
 * The committed frame owns identity and orthographic span. An initial frame,
 * snapped pose or changed camera ID draws directly at the committed pose. */
export function sampleGameCamera2D({ camera2d: current, previousCamera2d: previous, alpha }:
  Pick<GameFrame, 'camera2d' | 'previousCamera2d' | 'alpha'>): GameCamera2D | undefined {
  if (!current || !previous || current.id !== previous.id || alpha === 1
    || (current.x === previous.x && current.y === previous.y)) return current
  return { ...current, x: previous.x + (current.x - previous.x) * alpha, y: previous.y + (current.y - previous.y) * alpha }
}
