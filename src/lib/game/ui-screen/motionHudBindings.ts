import { assertMotionGameInterface, motionGameEventAvailable, motionGamePortLimit, type MotionGameInterface } from '../../animation/gameInterface'
import type { ChronoScene } from '../../types'
import type { GameBehaviorEvent } from '../behavior/types'
import type { GameDataField } from '../data/gameData'
import { isGameSourceId } from '../sourceValidation'
import type { GameHudCompositionLink } from './types'

/** A Game signal selected on one instance. Graph signals use the published
 * port identity. Game Data changes are independent of the publishing graph. */
export type GameHudEventBinding = { readonly portId: string } & (
  | { readonly source: 'visualCode' }
  | { readonly source: 'gameData'; readonly fieldId: string }
)

/** The same authored output can route to transport or to the local Player graph. */
export interface GameHudCommandBinding {
  readonly portId: string
  readonly action: 'pause' | 'hudCommand'
}

export type GameHudSignal = Extract<GameBehaviorEvent, { kind: 'hudSignal' | 'gameData' }>

/** The retained source metadata needed to diagnose a Game link. */
export interface MotionHudSource {
  readonly gameInterface?: MotionGameInterface
  readonly timelines?: ChronoScene['timelines']
  readonly stateMachines?: ChronoScene['stateMachines']
}

/** Check only the serialized shape. Missing references remain repairable in the Inspector. */
export function assertGameHudPortBindings(link: GameHudCompositionLink): void {
  for (const bindings of [link.eventBindings, link.commandBindings]) {
    if (bindings === undefined) continue
    if (!Array.isArray(bindings) || bindings.length > motionGamePortLimit) throw new Error('Invalid HUD port bindings.')
    const seen = new Set<string>()
    for (const row of bindings) {
      if (!row || !isGameSourceId(row.portId) || seen.has(row.portId)) throw new Error('Duplicate or invalid HUD port binding.')
      seen.add(row.portId)
    }
  }
  for (const row of link.eventBindings ?? []) {
    if (row.source !== 'visualCode' && (row.source !== 'gameData' || !isGameSourceId(row.fieldId))) throw new Error('Invalid HUD event source.')
  }
  for (const row of link.commandBindings ?? []) {
    if (row.action !== 'pause' && row.action !== 'hudCommand') throw new Error('Invalid HUD command destination.')
  }
}

/** Check published ports against the pinned source without repairing stale IDs. */
export function describeGameHudPortIssue(link: GameHudCompositionLink, source: MotionHudSource,
  fields?: readonly GameDataField[]): string | undefined {
  const schema = source.gameInterface
  try { assertMotionGameInterface(schema) }
  catch (error) { return error instanceof Error ? error.message : String(error) }
  for (const row of link.dataBindings ?? []) {
    if (row.publishedType && !schema?.values.some(port => port.id === row.parameterId && port.type === row.publishedType)) {
      return `Published value input ${row.parameterId} is missing or changed type.`
    }
  }
  for (const row of link.eventBindings ?? []) {
    const event = schema?.events.find(port => port.id === row.portId)
    if (!event || !motionGameEventAvailable({ timelines: source.timelines ?? [], stateMachines: source.stateMachines }, event)) {
      return `Event input ${row.portId} or its Motion target is missing.`
    }
    if (row.source === 'gameData' && fields && !fields.some(field => field.id === row.fieldId)) {
      return `Event input ${row.portId} refers to missing Game Data ${row.fieldId}.`
    }
  }
  for (const row of link.commandBindings ?? []) {
    if (!schema?.commands.some(port => port.id === row.portId)) return `Command output ${row.portId} is missing.`
  }
}
