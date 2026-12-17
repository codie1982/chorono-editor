import type { AIToolProperty } from '../../ai/types'
import type { ChronoScene } from '../../types'
import { clipboardInsertions, copySelectedKeys } from '../keyframeClipboard'
import type { SelectedKeyframe } from '../keyframeSelection'
import { makePasteKfCmd, makeScaleKeysCmd, makeStaggerKeysCmd, makeAlignToFrameCmd, makeMirrorTimingCmd,
  makeReverseValuesCmd, makeFlattenSegmentCmd, type EditorCommand } from '../../editor/commands-keyframe'
import type { KeyCollisionPolicy } from './keyframeBatch'
import type { TimelineAuthoringContext } from './TimelineAuthoringContext'

interface TimeOptions { collisionPolicy?: KeyCollisionPolicy }
export type SelectionEdit = { keys: { target: string; keyId: string }[] } & (
  | ({ operation: 'paste'; timeMs: number; sourceTimelineId?: string } & TimeOptions)
  | ({ operation: 'scale'; pivotMs: number; factor: number } & TimeOptions)
  | ({ operation: 'stagger'; offsetMs: number; direction: 'forward' | 'backward' } & TimeOptions)
  | ({ operation: 'alignToFrame' | 'mirrorTiming' } & TimeOptions)
  | { operation: 'reverseValues' | 'flatten' }
)

const collisionPolicy: AIToolProperty = { type: 'string', enum: ['reject', 'overwrite'],
  description: 'Reject by default. Overwrite replaces only unselected keys at the destination.' }

/** Keep each variant closed so misspelled settings cannot silently change an edit. */
export function selectionSchemas(identity: Record<string, AIToolProperty>): AIToolProperty[] {
  const variant = (name: string, description: string, fields: Record<string, AIToolProperty>, minimum = 2,
    time = true): AIToolProperty => ({
    type: 'object', additionalProperties: false, required: ['operation', 'keys', ...Object.keys(fields)],
    properties: {
      operation: { type: 'string', enum: [name], description },
      keys: { type: 'array', minItems: minimum, maxItems: name === 'flatten' ? 2 : 1000,
        description: 'Exact key IDs. Ties use input order during stagger.', items: {
          type: 'object', additionalProperties: false, required: ['target', 'keyId'], properties: identity,
        } },
      ...(time && { collisionPolicy }), ...fields,
      ...(name === 'paste' && { sourceTimelineId: { type: 'string', minLength: 1, description: 'Optional source timeline, default destination.' } }),
    },
  })
  return [
    variant('paste', 'Copy existing keys to another local time, retaining relative spacing and curve data.', {
      timeMs: { type: 'number', minimum: 0, description: 'Destination for the earliest key in local milliseconds.' },
    }, 1),
    variant('scale', 'Scale local times about a fixed pivot.', {
      pivotMs: { type: 'number', minimum: 0, description: 'Fixed local pivot in milliseconds.' },
      factor: { type: 'number', exclusiveMinimum: 0, description: 'Positive time multiplier.' },
    }, 1),
    variant('stagger', 'Apply increasing offsets in stable chronological order.', {
      offsetMs: { type: 'number', minimum: 0, description: 'Step in milliseconds.' },
      direction: { type: 'string', enum: ['forward', 'backward'], description: 'Add or subtract each step.' },
    }),
    variant('alignToFrame', 'Round to the nearest composition frame.', {}, 1),
    variant('mirrorTiming', 'Reflect time about the shared selection midpoint.', {}),
    variant('reverseValues', 'Reflect numeric values around the selection range midpoint.', {}, 2, false),
    variant('flatten', 'Set the second numeric value equal to the first on an adjacent segment.', {}, 2, false),
  ]
}

/** Reuse editor commands for an already validated selection. No partial
 * numeric edits. Stagger sorts a fresh array and uses original order on ties. */
export function selectionCommand(scene: ChronoScene, edit: SelectionEdit, selection: SelectedKeyframe[], destination: string,
  context?: TimelineAuthoringContext): EditorCommand {
  const items = selection.map(({ timelineId, target, kf }) => ({ timelineId, target, kfId: kf.id, fromMs: kf.timeMs }))
  const options = { context, collisionPolicy: 'collisionPolicy' in edit ? edit.collisionPolicy : undefined }
  if (edit.operation === 'paste') {
    const entries = copySelectedKeys(selection)
    return makePasteKfCmd(clipboardInsertions(scene, entries, destination, edit.timeMs), options)
  }
  if (edit.operation === 'scale') return makeScaleKeysCmd(items, edit.pivotMs, edit.factor, options)
  if (edit.operation === 'stagger') {
    const sorted = items.sort((a, b) => a.fromMs - b.fromMs).map((item, index) => ({ ...item, index }))
    return makeStaggerKeysCmd(sorted, edit.offsetMs, edit.direction, options)
  }
  if (edit.operation === 'alignToFrame') return makeAlignToFrameCmd(scene, items, scene.composition.frameRate, options)
    ?? { label: 'Already aligned', execute: value => value, undo: value => value }
  if (edit.operation === 'mirrorTiming') return makeMirrorTimingCmd(scene, items, options)!
  if (selection.some(s => typeof s.kf.value !== 'number')) throw new Error('Select only numeric keys.')
  if (edit.operation === 'reverseValues') return makeReverseValuesCmd(scene, items, context)!
  const [a, b] = items
  const track = scene.timelines.find(t => t.id === a.timelineId)!.tracks.find(t => t.target === a.target)!
  const index = track.keyframes.findIndex(k => k.id === a.kfId)
  if (a.target !== b.target || track.keyframes[index + 1]?.id !== b.kfId || b.fromMs <= a.fromMs)
    throw new Error('Select two consecutive keys in forward order on one track.')
  return makeFlattenSegmentCmd(scene, a.timelineId, a.target, a.kfId, b.kfId, context)!
}
