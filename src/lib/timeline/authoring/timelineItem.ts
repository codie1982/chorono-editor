import Ajv from 'ajv'
import type { AIToolProperty } from '../../ai/types'
import type { ChronoScene, TimelineMarker, TimelineEvent } from '../../types'
import { makeAddMarkerCmd, makeUpdateMarkerCmd, makeDeleteMarkerCmd,
  makeAddEventCmd, makeUpdateEventCmd, makeDeleteEventCmd } from '../../editor/commands-timeline'
import { boundedKeyTime } from './keyTimePolicy'

type ItemEdit = { id: string; operation: 'add' | 'update' | 'remove'; timeMs?: number } & (
  { kind: 'marker' } & Partial<Omit<TimelineMarker,'id'>> | { kind: 'event' } & Partial<Omit<TimelineEvent,'id'>>
)

/** Share strict marker and event shapes between QuickJS and MCP. */
function variant(kind: 'marker' | 'event', operation: string): AIToolProperty {
  const properties: Record<string, AIToolProperty> = {
    kind: { type: 'string', enum: [kind], description: 'Timeline entry family.' },
    operation: { type: 'string', enum: [operation], description: 'One change by stable ID.' },
    id: { type: 'string', minLength: 1, maxLength: 256, description: 'Stable ID, unique within this entry family.' },
  }
  if (operation !== 'remove') {
    properties.timeMs = { type: 'number', minimum: 0, description: 'Timeline-local milliseconds, including fractions.' }
    if (kind === 'marker') {
      properties.label = { type: 'string', maxLength: 1024, description: 'Marker text.' }
      properties.color = { type: 'string', maxLength: 128, description: 'Display color.' }
      properties.type = { type: 'string', enum: ['beat','note','scene','export','warning'], description: 'Marker category.' }
    } else {
      properties.name = { type: 'string', minLength: 1, maxLength: 256, description: 'Event name.' }
      properties.payload = { type: 'object', description: 'Complete JSON event payload. Omit to keep the current object.' }
    }
  }
  const required = ['kind','operation','id']
  if (operation === 'add') required.push('timeMs', kind === 'marker' ? 'label' : 'name')
  return { type: 'object', properties, required, additionalProperties: false }
}

export const timelineItemSchema: AIToolProperty = { description: 'One marker or event in the current Timeline.',
  anyOf: ['add','update','remove'].flatMap(op => [variant('marker', op), variant('event', op)]) }
const valid = new Ajv({ strict: false }).compile<ItemEdit>(timelineItemSchema)

/** Resolve one entry without replacing unrelated items. Native event commands
 * keep stable time order. The caller supplies the current scene for one Undo. */
export function timelineItemCommand(scene: ChronoScene, timelineId: string, input: unknown) {
  if (!valid(input)) throw new Error('Invalid timeline marker or event edit.')
  const timeline = scene.timelines.find(t => t.id === timelineId)
  if (!timeline) throw new Error('Unknown timeline.')
  const { operation, kind, id, ...patch } = structuredClone(input)
  if (operation === 'update' && !Object.keys(patch).length) throw new Error('Supply an item field to update.')
  const entries = (kind === 'marker' ? timeline.markers : timeline.events) ?? []
  const count = entries.filter(item => item.id === id).length
  if (count !== (operation === 'add' ? 0 : 1)) throw new Error('Missing or duplicate timeline item ID.')
  if (patch.timeMs !== undefined) patch.timeMs = boundedKeyTime(patch.timeMs, timeline.durationMs)
  if (kind === 'marker') {
    const before = timeline.markers?.find(item => item.id === id)
    if (operation === 'remove') return makeDeleteMarkerCmd(timelineId, before!)
    const next = { ...before, ...patch, id } as TimelineMarker
    return before ? makeUpdateMarkerCmd(timelineId, id, before, next) : makeAddMarkerCmd(timelineId, next)
  }
  const before = timeline.events?.find(item => item.id === id)
  if (operation === 'remove') return makeDeleteEventCmd(timelineId, before!)
  const next = { ...before, ...patch, id } as TimelineEvent
  return before ? makeUpdateEventCmd(timelineId, id, before, next) : makeAddEventCmd(timelineId, next)
}
