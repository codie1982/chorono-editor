import type { ChronoScene, SceneParameter } from '../types'

/** Published composition inputs reuse the source parameter's ID and type.
 * Event and command identities belong to this composition, not its instances. */
export interface MotionGameInterface {
  readonly version: 1
  readonly values: readonly { readonly id: string; readonly type: 'number' | 'boolean' | 'string' }[]
  readonly events: readonly MotionGameEventInput[]
  readonly commands: readonly MotionGameCommandOutput[]
}

/** A pulse restarts an authored segment or dispatches one named machine event. */
export type MotionGameEventInput = { readonly id: string; readonly name: string } & (
  | { readonly kind: 'segment'; readonly timelineId: string; readonly segmentId: string }
  | { readonly kind: 'stateMachine'; readonly machineId: string; readonly event: string }
)

/** Focusable activation region in source design pixels, independent of artwork. */
export interface MotionGameCommandOutput {
  readonly id: string
  readonly name: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export const emptyMotionGameInterface: MotionGameInterface = { version: 1, values: [], events: [], commands: [] }
export const motionGamePortLimit = 64

/** Select the scalar parameter family shared by Motion bindings and Game Data. */
export function isMotionGameValueType(type: SceneParameter['type']): type is MotionGameInterface['values'][number]['type'] {
  return type === 'number' || type === 'boolean' || type === 'string'
}

/** Admit one bounded, visible source label or Motion reference. */
function isLabel(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value)
}

/** Address a port on the source asset, even when a copied Motion document
 * retains the same local port IDs. This is independent of displayed names. */
export function motionGamePortAddress(compositionId: string, portId: string): string {
  return JSON.stringify([compositionId, portId])
}

/** Validate the bounded serialized address used by Game execution and replay. */
export function isMotionGamePortAddress(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 660 || !value.startsWith('[')) return false
  try {
    const parts: unknown = JSON.parse(value)
    return Array.isArray(parts) && parts.length === 2 && parts.every(isLabel)
      && value === motionGamePortAddress(parts[0], parts[1])
  } catch { return false }
}

/** Admit a portable contract. Stale references remain editable and are
 * diagnosed when a Game attempts to use them. */
export function assertMotionGameInterface(value: MotionGameInterface | undefined): void {
  if (value === undefined) return
  if (!value || value.version !== 1) throw new Error('Invalid 2D Motion Game Interface version.')
  const ids = new Set<string>()
  for (const ports of [value.values, value.events, value.commands]) {
    if (!Array.isArray(ports) || ports.length > motionGamePortLimit) throw new Error('Invalid 2D Motion Game Interface port list.')
    for (const port of ports) {
      if (!port || !isLabel(port.id) || ids.has(port.id)) throw new Error('Invalid or duplicate 2D Motion Game Interface port identity.')
      ids.add(port.id)
    }
  }
  for (const port of value.values) {
    if (!isMotionGameValueType(port.type)) throw new Error('Invalid 2D Motion Game Interface value type.')
  }
  for (const port of value.events) {
    const target = port.kind === 'segment' ? isLabel(port.timelineId) && isLabel(port.segmentId)
      : port.kind === 'stateMachine' && isLabel(port.machineId) && isLabel(port.event)
    if (!isLabel(port.name) || !target) throw new Error('Invalid 2D Motion Game Interface event input.')
  }
  for (const port of value.commands) {
    if (!isLabel(port.name) || ![port.x, port.y, port.width, port.height].every(n => Number.isFinite(n) && Math.abs(n) <= 65536)
      || port.width < 1 || port.height < 1) throw new Error('Invalid 2D Motion Game Interface command region.')
  }
}

/** Check a published pulse against the retained Motion revision. */
export function motionGameEventAvailable(scene: Pick<ChronoScene, 'timelines' | 'stateMachines'>, event: MotionGameEventInput): boolean {
  if (event.kind === 'segment') return scene.timelines.some(timeline => timeline.id === event.timelineId
    && timeline.segments?.some(segment => segment.id === event.segmentId))
  return !!scene.stateMachines?.find(machine => machine.id === event.machineId)?.transitions.some(transition =>
    transition.trigger === event.event)
}
