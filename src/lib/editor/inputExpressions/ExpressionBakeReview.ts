import type { ChronoScene } from '../../types'
import type { ParamValueMap } from '../../runtime/paramResolver'
import { preparePropertyExpressionBake, type PreparedPropertyExpressionBake } from '../../expression/properties/preparePropertyExpressionBake'
import { makeApplyPropertyExpressionBakeCmd } from './PropertyExpressionBakeCommand'
import { buildParamValues } from '../../runtime/paramResolver'

export interface ExpressionRequest {
  layerId: string; path: string; startMs: number; endMs: number; fps: number; tolerance: number
}

/** Compare exact scalar inputs even when the player reused its mutable map.
 * Without a playback host scripts consistently use authored defaults. */
export function bakeInputsChanged(review: PreparedPropertyExpressionBake, live?: ParamValueMap) {
  const values = live ?? buildParamValues(review.source.parameters, new Map())
  if (values.size !== review.parameterValues.size) return true
  let changed = false
  review.parameterValues.forEach((v, key) => { if (!values.has(key) || values.get(key) !== v) changed = true })
  return changed
}

/** One bounded pending review per document or script. A second preview
 * replaces it. Consume once against the same immutable source and parameter
 * values. Preview metadata is detached and never includes the source scene. */
export class ExpressionBakeReview {
  private pending?: { id: string; prepared: PreparedPropertyExpressionBake; revision?: number; expires: number }

  /** Sample composition milliseconds with the existing typed bake limits. */
  preview(scene: ChronoScene, request: ExpressionRequest, live?: ParamValueMap, revision?: number) {
    this.pending = undefined
    const { layerId, path, startMs, endMs, fps, tolerance } = request
    const prepared = preparePropertyExpressionBake(scene, layerId, path, { startMs, endMs, fps, tolerance }, live)
    const id = crypto.randomUUID()
    this.pending = { id, prepared, revision, expires: Date.now() + 300000 }
    return { previewId: id, layerId, path, timelineId: prepared.timeline.id, resultType: prepared.resultType,
      report: { ...prepared.report }, parameterCount: prepared.parameterValues.size, options: { ...prepared.options } }
  }

  /** Reject changed source, overrides, expired reviews and replay. */
  consume(scene: ChronoScene, id: string, live?: ParamValueMap, revision?: number) {
    const review = this.pending
    if (!review || review.id !== id) throw new Error('Preview this expression again before applying.')
    this.pending = undefined
    if (review.revision !== revision || review.expires <= Date.now() || review.prepared.source !== scene ||
        bakeInputsChanged(review.prepared, live)) throw new Error('Source, parameters or preview changed. Preview again.')
    return makeApplyPropertyExpressionBakeCmd(review.prepared)
  }
}

/** Document lifetime owns the pending preview. Releasing the document also
 * releases the sampled track. No scene JSON or Undo entry owns this handle. */
const documents = new WeakMap<AbortSignal, ExpressionBakeReview>()
export function documentExpressionReview(signal: AbortSignal) {
  if (signal.aborted) throw new Error('The document closed.')
  let review = documents.get(signal)
  if (!review) {
    review = new ExpressionBakeReview()
    documents.set(signal, review)
    signal.addEventListener('abort', () => documents.delete(signal), { once: true })
  }
  return review
}
