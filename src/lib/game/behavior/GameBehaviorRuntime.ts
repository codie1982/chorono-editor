import type { GameEvent } from '../runtime/contacts'
import type { Level } from '../types'
import { compileGameBehaviors, type BoundGameBehavior } from './compiler'
import type { GameBehaviorConfiguration, GameBehaviorEntry, GameBehaviorEvent, GameLevelRequest } from './types'

interface DoorState {
  readonly duration: number
  readonly position: number
  readonly direction: -1 | 0 | 1
  readonly angle: number
  readonly changedAt: number
  readonly revision: number
}

interface DoorCompletion {
  readonly entityId: string
  readonly type: 'doorOpened' | 'doorClosed'
  readonly revision: number
}

const maxInvocationsPerTick = 256

/** Execute the fixed operation profile against data detached from authoring.
 * Each invocation stages its value writes and host events before committing.
 * Later invocations see earlier commits in the deterministic tick order.
 * All maps, queued completions and host requests belong to this runtime.
 */
export class GameBehaviorRuntime {
  private readonly bindings: ReturnType<typeof compileGameBehaviors>
  private readonly exits: ReadonlyMap<string, Level['exits'][number]>
  private readonly switches = new Set<string>()
  private readonly doors = new Map<string, DoorState>()
  private readonly disabledSolids = new Set<string>()
  private readonly consumed = new Set<string>()
  private readonly maxHealth: number
  private playerHealth: number
  private completions: DoorCompletion[] = []
  private request?: GameLevelRequest

  constructor(level: Level, configuration: GameBehaviorConfiguration) {
    this.bindings = compileGameBehaviors(level, configuration)
    this.exits = new Map(level.exits.map(exit => [exit.id, { ...exit }] as const))
    this.maxHealth = configuration.maxHealth ?? 100
    this.playerHealth = configuration.initialHealth ?? this.maxHealth
    if (!Number.isFinite(this.maxHealth) || this.maxHealth <= 0 || !Number.isFinite(this.playerHealth)
      || this.playerHealth < 0 || this.playerHealth > this.maxHealth) throw new Error('Invalid initial Game Health or Maximum Health.')
    if (configuration.initialConsumed !== undefined && (!Array.isArray(configuration.initialConsumed)
      || configuration.initialConsumed.some(id => typeof id !== 'string'))) throw new Error('Invalid Game pickup checkpoint IDs.')
    for (const id of configuration.initialConsumed ?? []) {
      const graph = this.bindings.get(id)?.graph
      if (graph && Array.from(graph.nodes.values()).some(node => node.type === 'heal')) this.consumed.add(id)
    }
  }

  get health(): number { return this.playerHealth }
  get levelRequest(): GameLevelRequest | undefined { return this.request }
  /** Copy the currently consumed pickups in stable order for checkpoint capture. */
  get consumedEntityIds(): readonly string[] { return Array.from(this.consumed).sort() }

  /** Acknowledge a pending host request, for example after failed staging. */
  takeLevelRequest(): GameLevelRequest | undefined {
    const request = this.request
    this.request = undefined
    return request
  }

  /** Include fixed solids until an authored invocation disables or consumes their actor. */
  isSolid(id: string): boolean { return !this.disabledSolids.has(id) && !this.consumed.has(id) }

  /** A consumed pickup stays absent for the lifetime of this Level session. */
  isConsumed(id: string): boolean { return this.consumed.has(id) }

  /** Return detached progress and display angle without modifying the physics pose. */
  doorPose(id: string): { doorProgress: number; doorAngleDegrees: number } | undefined {
    const door = this.doors.get(id)
    if (!door) return undefined
    const u = door.position / door.duration
    return { doorProgress: u, doorAngleDegrees: door.angle * u * u * (3 - 2 * u) }
  }

  /** Dispatch the previous tick's completions, then current contacts and
   * interaction edges. Nodes never recursively dispatch new entry events.
   * Animation advances after behavior and queues completion for the next tick.
   */
  tick(
    tick: number, input: readonly GameEvent[], overlapping: ReadonlySet<string>,
    solidRejection: (entityId: string, enabled: boolean) => string | undefined,
  ): GameBehaviorEvent[] {
    const output: GameBehaviorEvent[] = []
    const completions = this.completions
    this.completions = []
    let invocations = 0
    const dispatch = (type: GameBehaviorEntry, entityId: string) => {
      const bound = this.bindings.get(entityId)
      if (!bound || !bound.graph.entries[type] || this.consumed.has(entityId)) return
      if (++invocations > maxInvocationsPerTick) {
        if (invocations === maxInvocationsPerTick + 1) output.push({
          kind: 'fault', tick, entityId, graphId: bound.graph.id,
          nodeId: bound.graph.entries[type]!, message: 'Game behavior tick budget exceeded.',
        })
        return
      }
      this.invoke(type, entityId, tick, bound, overlapping, solidRejection, output)
    }
    for (const completion of completions) {
      if (this.doors.get(completion.entityId)?.revision === completion.revision) dispatch(completion.type, completion.entityId)
    }
    for (const event of input) dispatch(event.type, event.targetId)
    this.doors.forEach((current, entityId) => {
      if (!current.direction || current.changedAt === tick) return
      const position = current.position + current.direction
      const atEndpoint = position === 0 || position === current.duration
      const door: DoorState = { ...current, position, direction: atEndpoint ? 0 : current.direction }
      this.doors.set(entityId, door)
      if (atEndpoint) this.completeDoor(entityId, door, tick, output)
    })
    return output
  }

  /** Stage and publish one acyclic invocation. Its diagnostics identify the
   * first rejected node. Earlier unpublished effects from that invocation are
   * discarded on failure, including sound and level requests.
   */
  private invoke(
    entry: GameBehaviorEntry, entityId: string, tick: number, bound: BoundGameBehavior,
    overlapping: ReadonlySet<string>, solidRejection: (entityId: string, enabled: boolean) => string | undefined,
    output: GameBehaviorEvent[],
  ): void {
    const { binding, graph } = bound
    const local: GameBehaviorEvent[] = []
    const initialDoor = this.doors.get(entityId)
    let door = initialDoor
    let switchOn = this.switches.has(entityId)
    let solid = !this.disabledSolids.has(entityId)
    let consumed = false
    let health = this.playerHealth
    let request = this.request
    let nodeId = graph.entries[entry]
    while (nodeId !== undefined) {
      const node = graph.nodes.get(nodeId)!
      if (node.type === 'branchSwitch') {
        const switchId = node.switchId ?? binding.switchId!
        const active = switchId === entityId ? switchOn : this.switches.has(switchId)
        nodeId = active ? node.ifTrue : node.ifFalse
        continue
      }
      if (node.type === 'branchDoorOpen') {
        nodeId = door && door.position === door.duration && !door.direction ? node.ifTrue : node.ifFalse
        continue
      }
      switch (node.type) {
        case 'toggleSwitch':
          switchOn = !switchOn
          local.push({ kind: 'switch', tick, entityId, value: switchOn })
          break
        case 'moveDoor': {
          const next = changeDoorDirection(door, node, tick)
          if (door !== next) local.push({ kind: 'doorStarted', tick, entityId, revision: next.revision })
          door = next
          break
        }
        case 'setCollider': {
          const failure = solidRejection(entityId, node.enabled)
          if (failure) {
            output.push({ kind: 'fault', tick, entityId, graphId: graph.id, nodeId, message: failure })
            return
          }
          solid = node.enabled
          break
        }
        case 'hint':
          local.push({ kind: 'hint', tick, entityId, text: node.text })
          break
        case 'heal': {
          const next = Math.min(this.maxHealth, health + node.amount)
          const amount = next - health
          if (consumed || amount <= 0) break
          health = next
          consumed = true
          local.push({ kind: 'heal', tick, entityId, amount, health })
          break
        }
        case 'playSound':
          local.push({ kind: 'sound', tick, entityId, assetId: node.assetId })
          break
        case 'requestLevel': {
          if (request || entry !== 'enter' && !(entry === 'doorOpened' && overlapping.has(entityId))) break
          const exit = this.exits.get(node.exitId ?? binding.exitId!)!
          request = { tick, entityId, levelId: exit.levelId, spawnId: exit.spawnId }
          local.push({ kind: 'levelRequest', ...request })
          break
        }
      }
      nodeId = node.type === 'heal' && !consumed ? undefined : node.next
    }
    if (switchOn) this.switches.add(entityId)
    else this.switches.delete(entityId)
    if (solid) this.disabledSolids.delete(entityId)
    else this.disabledSolids.add(entityId)
    if (consumed) this.consumed.add(entityId)
    if (door && door !== initialDoor) this.doors.set(entityId, door)
    this.playerHealth = health
    this.request = request
    output.push(...local)
    if (door && door !== initialDoor && !door.direction) this.completeDoor(entityId, door, tick, output)
  }

  /** Publish one animation completion and enqueue a later graph invocation. */
  private completeDoor(entityId: string, door: DoorState, tick: number, output: GameBehaviorEvent[]): void {
    const type = door.position > 0 ? 'doorOpened' : 'doorClosed'
    const { revision } = door
    this.completions.push({ entityId, type, revision })
    output.push({ kind: type, tick, entityId, revision })
  }
}

/** Start or reverse progress in integer ticks. Reversal preserves the current
 * pose and reuses the original duration. Zero duration snaps to the endpoint.
 */
function changeDoorDirection(
  door: DoorState | undefined, node: { mode: 'openOnce' | 'toggle'; durationTicks: number; openAngleDegrees: number }, tick: number,
): DoorState {
  if (door && node.mode === 'openOnce') return door
  const duration = door?.duration ?? Math.max(1, node.durationTicks)
  const position = door?.position ?? 0
  const opening = door?.direction ? door.direction < 0 : position === 0
  return {
    duration,
    position: node.durationTicks === 0 ? opening ? duration : 0 : position,
    direction: node.durationTicks === 0 ? 0 : opening ? 1 : -1,
    angle: door?.angle ?? node.openAngleDegrees,
    changedAt: tick,
    revision: (door?.revision ?? 0) + 1,
  }
}
