import { validUvPoint, type UvPin, type UvPoint } from '../modelUvChannels'
import type { UvUnwrapRequest, UvUnwrapResult } from './unwrapModelUv'
import type { UvSolveQuality } from './sparseLeastSquares'

export interface UvPinSolve {
  readonly id: number
  readonly target: UvPoint
  readonly quality: UvSolveQuality
}
export interface LiveUvUnwrapInput {
  readonly request: UvUnwrapRequest
  readonly cornerIds: readonly string[]
}
export type LiveUvWorkerRequest = { kind: 'prepare'; input: LiveUvUnwrapInput } | { kind: 'solve'; solve: UvPinSolve }
export type LiveUvWorkerReply = { kind: 'ready' } | { kind: 'failed'; message: string }
  | { kind: 'result'; id: number; result: UvUnwrapResult } | { kind: 'invalid'; id: number; message: string }

/** Replace only the grabbed pin group while retaining its individual pin
 * kinds and weights. The same pin map is used to solve and to commit. */
export function moveUvPinTargets(pins: UvUnwrapRequest['pins'], ids: readonly string[], target: UvPoint): Readonly<Record<string, UvPin>> {
  if (!ids.length || !validUvPoint(target)) throw new Error('Invalid UV pin position.')
  const next = { ...pins }
  for (const id of ids) {
    if (!Object.hasOwn(pins, id)) throw new Error('The UV pin is no longer available.')
    next[id] = { ...pins[id], uv: target }
  }
  return next
}
