import type { UvPosition } from './uvProjection'
import type { UvPoint } from './modelUvChannels'

/** Pixel dimensions accepted by the atlas controls and all UV tools. */
export function validUvResolution(resolution: unknown): resolution is UvPoint {
  return Array.isArray(resolution) && resolution.length === 2 && resolution.every(value => Number.isInteger(value) && value >= 1 && value <= 32768)
}

/** Reject unsupported texture dimensions before doing pixel-space work. */
export function assertUvResolution(resolution: UvPoint): void {
  if (!validUvResolution(resolution)) throw new Error('Texture dimensions must be between 1 and 32768 pixels.')
}

/** Apply only the committed linear part, since tangent gradients use deltas
 * and must be independent of large scene translations. */
export function affineUvPositions(matrix?: readonly number[]): (point: UvPosition) => UvPosition {
  if (!matrix || matrix.length !== 16 || !matrix.every(Number.isFinite))
    throw new Error('The mesh world transform is unavailable for physical UV measurements.')
  return ([x, y, z]) => [
    matrix[0] * x + matrix[4] * y + matrix[8] * z,
    matrix[1] * x + matrix[5] * y + matrix[9] * z,
    matrix[2] * x + matrix[6] * y + matrix[10] * z,
  ]
}
