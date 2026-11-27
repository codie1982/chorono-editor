import type { UvPoint } from '../modelUvChannels'

/** Convert UV units to square texels normalized by the shortest texture side. */
export function squareUvMetric(aspect: readonly [width: number, height: number] = [1, 1]): UvPoint {
  const [width, height] = aspect
  const shortest = Math.min(width, height)
  const ratio = Math.max(width, height) / shortest
  if (!(shortest > 0 && Number.isFinite(ratio))) throw new Error('Texture width and height must be positive and finite.')
  return [width / shortest, height / shortest]
}
