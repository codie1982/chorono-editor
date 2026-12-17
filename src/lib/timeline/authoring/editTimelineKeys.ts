import { selectionCommand, selectionSchemas, type SelectionEdit } from './selectionEdit'
import Ajv from 'ajv'
import type { AIToolProperty } from '../../ai/types'
import { animatableValueSchema } from '../../animation/typedValueSchema'
import type { AnimatableValue, ChronoScene, Keyframe, Track } from '../../types'
import { makeBulkDeleteKfCmd, makeBulkMoveKfCmd, makeDeleteKfCmd, type EditorCommand } from '../../editor/commands-keyframe'
import { boundedKeyTime, sameKeyTime } from './keyTimePolicy'
import { prepareSetKey } from './setKey'
import type { TimelineAuthoringContext } from './TimelineAuthoringContext'
import { assertTimelineEditTarget } from './timelinePropertyScope'

interface KeyIdentity { target: string; keyId: string }
interface KeyMove extends KeyIdentity { fromMs: number; timeMs: number }

export type TimelineKeyEdit = SelectionEdit
  | { operation: 'move'; keys: KeyMove[] }
  | { operation: 'delete'; keys: KeyIdentity[] }
  | { operation: 'toggle'; layerId: string; property: string; timeMs: number; value?: AnimatableValue }

const identity = {
  target: { type: 'string', description: 'Existing full track target from get_timeline, e.g. layers.card.transform.x.' },
  keyId: { type: 'string', description: 'Existing stable key ID from its track.' },
}
const timeMs = { type: 'number', minimum: 0, description: 'Timeline-local milliseconds, including fractional values.' }

/** Shared strict payload for the native MCP action and the isolated Timeline handle. */
export const timelineKeyEditSchema: AIToolProperty = {
  description: 'One atomic exact-key operation on the existing Timeline.',
  anyOf: [
    ...selectionSchemas(identity),
    { type: 'object', additionalProperties: false, required: ['operation', 'keys'], properties: {
      operation: { type: 'string', enum: ['move'], description: 'Move existing keys simultaneously.' },
      keys: { type: 'array', minItems: 1, maxItems: 1000, description: 'Existing key IDs with current and destination times.', items: {
        type: 'object', additionalProperties: false, required: ['target', 'keyId', 'fromMs', 'timeMs'],
        properties: { ...identity, fromMs: timeMs, timeMs },
      } },
    } },
    { type: 'object', additionalProperties: false, required: ['operation', 'keys'], properties: {
      operation: { type: 'string', enum: ['delete'], description: 'Remove existing keys by ID.' },
      keys: { type: 'array', minItems: 1, maxItems: 1000, description: 'Existing full target and key ID pairs.', items: {
        type: 'object', additionalProperties: false, required: ['target', 'keyId'], properties: identity,
      } },
    } },
    { type: 'object', additionalProperties: false, required: ['operation', 'layerId', 'property', 'timeMs'], properties: {
      operation: { type: 'string', enum: ['toggle'], description: 'Remove or insert the key at one exact local time.' },
      layerId: { type: 'string', description: 'Existing editable layer ID.' },
      property: { type: 'string', description: 'Registered layer-relative property path such as transform.x.' },
      timeMs, value: animatableValueSchema,
    } },
  ],
}

const validateEdit = new Ajv({ strict: false }).compile<TimelineKeyEdit>(timelineKeyEditSchema)

/** Resolve exact stable key selections to native move/delete commands. Moves
 * use simultaneous collision rejection and allow swaps. Toggle removes the
 * one matching local time within the common 1e-6 ms tolerance, or inserts an
 * explicit/current value through Set Key. Any invalid selection aborts the
 * whole edit. Existing channel metadata and other Timeline owners survive. */
export function prepareTimelineKeyEdit(scene: ChronoScene, timelineId: string, edit: unknown,
  context?: TimelineAuthoringContext): EditorCommand {
  if (!validateEdit(edit)) throw new Error('Invalid timeline key edit. Supply a valid operation and exact key selection.')
  const timeline = scene.timelines.find(item => item.id === timelineId)
  if (!timeline) throw new Error('The Timeline no longer exists.')
  const sourceId = edit.operation === 'paste' ? edit.sourceTimelineId ?? timelineId : timelineId
  if (context?.kind === 'content' && sourceId !== timelineId) throw new Error('Cannot paste from outside the current clip.')
  const source = scene.timelines.find(t => t.id === sourceId)
  if (!source) throw new Error('Unknown source timeline.')
  const tracks = new Map<string, Track>()
  const ambiguousTargets = new Set<string>()
  for (const track of source.tracks) {
    if (tracks.has(track.target)) ambiguousTargets.add(track.target)
    tracks.set(track.target, track)
  }
  const checked = new Set<string>()
  const checkTarget = (target: string) => {
    if (checked.has(target)) return
    if (ambiguousTargets.has(target)) throw new Error(`More than one track addresses '${target}'.`)
    assertTimelineEditTarget(scene, timelineId, target, context)
    checked.add(target)
  }
  if (edit.operation === 'toggle') {
    const target = `layers.${edit.layerId}.${edit.property}`
    checkTarget(target)
    const time = boundedKeyTime(edit.timeMs, timeline.durationMs)
    const matches = tracks.get(target)?.keyframes.filter(key => sameKeyTime(key.timeMs, time)) ?? []
    if (matches.length > 1) throw new Error('Multiple keys share this time. Edit those keys by ID.')
    if (matches.length === 1) {
      if (tracks.get(target)!.keyframes.filter(key => key.id === matches[0].id).length !== 1) throw new Error('The key ID is ambiguous.')
      return makeDeleteKfCmd(timelineId, target, matches[0], context)
    }
    const plan = prepareSetKey(scene, { timelineId, context, timeMs: time, layerIds: [edit.layerId], keyset: 'selected',
      selectedTargets: new Set([target]), authoredValues: edit.value === undefined ? undefined : new Map([[target, edit.value]]) })
    if (!plan.command) throw new Error(plan.diagnostics.map(item => item.reason).join(' ') || 'This property cannot be keyed.')
    return plan.command
  }
  if (edit.operation === 'move') return makeBulkMoveKfCmd(edit.keys.map(key => {
    checkTarget(key.target)
    return { timelineId, target: key.target, kfId: key.keyId, fromMs: key.fromMs, toMs: key.timeMs }
  }), { context })

  const keysByTrack = new Map<string, Map<string, Keyframe | null>>()
  const selection = edit.keys.map(({ target, keyId }) => {
    checkTarget(target)
    let indexed = keysByTrack.get(target)
    if (!indexed) {
      indexed = new Map()
      for (const key of tracks.get(target)?.keyframes ?? []) indexed.set(key.id, indexed.has(key.id) ? null : key)
      keysByTrack.set(target, indexed)
    }
    const kf = indexed.get(keyId)
    if (!kf) throw new Error(`Key '${keyId}' is missing, repeated or ambiguous on '${target}'.`)
    indexed.delete(keyId)
    return { timelineId: sourceId, target, kf }
  })
  return edit.operation === 'delete' ? makeBulkDeleteKfCmd(selection, context) : selectionCommand(scene, edit, selection, timelineId, context)
}
