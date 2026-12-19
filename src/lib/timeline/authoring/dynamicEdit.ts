import { gradientChannels } from '../../paint/gradientChannels'
import { followPathOffsetChannels } from '../../path/followPathOffsets'
import { readPropertyPath } from '../../scene/properties/readPropertyPath'
import type { AnimatableValue, ChronoScene, Layer } from '../../types'
import { prepareSetKey } from './setKey'

/** Auto/playing REC records existing paint, emitter and follower offsets at local ms.
 * Schema or topology changes, preset replacements and graph edits remain
 * ordinary source edits. New keys leave base literals intact. */
export function prepareDynamicEdit(scene: ChronoScene, before: Layer, after: Layer, timelineId: string, timeMs: number) {
  const values = new Map<string, AnimatableValue>()
  const collect = (path: string) => {
    const from = readPropertyPath(before, path), to = readPropertyPath(after, path)
    if (to !== from && (typeof to === 'number' || typeof to === 'string')) values.set('layers.' + before.id + '.' + path, to)
  }
  const previous = before.particleEmitter, next = after.particleEmitter
  if (before.pathStroke && after.pathStroke && before.pathStroke.stroke !== after.pathStroke.stroke) {
    collect('pathStroke.stroke.width')
    collect('pathStroke.stroke.color')
  }
  if (before.followPath !== after.followPath && before.followPath?.pathLayerId === after.followPath?.pathLayerId) {
    for (const { path } of followPathOffsetChannels(before)) collect(path)
  }
  if (previous && next && previous.mode === next.mode && previous.simulation === next.simulation &&
    previous.emitter.shape === next.emitter.shape && previous.random === next.random) {
    for (const key of ['width','height','radius']) collect('particleEmitter.emitter.area.' + key)
    for (const axis of ['x','y']) for (const end of ['min','max']) collect('particleEmitter.animation.positionOffset.' + axis + '.' + end)
    for (const key of ['scaleX','scaleY']) collect('transform.' + key)
  }
  if (before.style !== after.style || before.text !== after.text) {
    const paths = new Set(gradientChannels(before).map(schema => schema.path))
    for (const { path } of gradientChannels(after)) if (paths.has(path)) collect(path)
  }
  if (!values.size) return
  return prepareSetKey(scene, { timelineId, layerIds: [before.id], timeMs, keyset: 'selected',
    selectedTargets: new Set(values.keys()), authoredValues: values })
}
