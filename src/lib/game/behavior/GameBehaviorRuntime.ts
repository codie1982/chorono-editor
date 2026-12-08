import type { GameDataValue } from '../data/gameData'
import type { GameIKTarget } from '../ik/types'
import type { GameAssemblyMotion } from '../assembly/gameAssemblyMotion'
import type { GameAnimationEvent, GameTimelineMarkerEvent } from '../animation/contracts'
import type { GameEvent } from '../runtime/contacts'
import type { Level } from '../types'
import type { GameParameterValue } from '../parameters/types'
import { isGameParameterValue } from '../parameters/validation'
import { boundGameActorLiteral, boundGameParameterId, compileGameBehaviors, GameBehaviorCompileError,
  type BoundGameBehavior, type GameBehaviorBindingLevel } from './compiler'
import { gameBehaviorProgramRevision, type GameBehaviorDebugger, type GameBehaviorObservedOperation } from './debugger'
import { gameBehaviorReferenceEngine, type GameBehaviorEngine, type GameBehaviorExecutable, type GameBehaviorHostStep } from './engine'
import { createGameBehaviorDataEvaluator, GameBehaviorDataFault, type GameBehaviorPoints } from './evaluateData'
import { advanceGameHinge, startGameHinge, type GameHingePlayback } from './hingePlayback'
import type { GameBehaviorProgram } from './program'
import { assertBehaviorReloadCompatible } from './reloadBehavior'
import type { GameBehaviorConfiguration, GameBehaviorEntry, GameBehaviorEvent, GameBehaviorFlowRequest, GameBehaviorGraph, GameLevelRequest } from './types'

interface DoorState {
  readonly nodeId: string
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
  readonly hinge: boolean
}

class GameBehaviorBudgetFault extends GameBehaviorDataFault {}

interface GameBehaviorTickContext {
  readonly overlapping: ReadonlySet<string>
  readonly solidRejection: (entityId: string, enabled: boolean) => string | undefined
  readonly points?: GameBehaviorPoints
  readonly motion?: GameAssemblyMotion
  readonly prepareIK?: (actorId: string, clear: boolean, target?: GameIKTarget, chainId?: string) => (tick: number) => void
}

const maxInvocationsPerTick = 256
const maxInstructionsPerGraphTick = 4096

/** Execute the fixed operation profile against data detached from authoring.
 * Each invocation stages its value writes and host events before committing.
 * Later invocations see earlier commits in the deterministic tick order.
 * All maps, queued completions and host requests belong to this runtime.
 * The transaction stays with its shared state in this orchestration class.
 * Spatial sampling, angle evaluation and opcode sequencing have separate owners.
 */
export class GameBehaviorRuntime {
  private readonly engine: GameBehaviorEngine
  private bindings: ReturnType<typeof compileGameBehaviors>
  private readonly bindingLevel: GameBehaviorBindingLevel
  private readonly parameterWrites = new Map<string, Map<string, GameParameterValue>>()
  private audioAssetIds?: ReadonlySet<string>
  private readonly exits: ReadonlyMap<string, Level['exits'][number]>
  private readonly switches = new Set<string>()
  private readonly doors = new Map<string, DoorState>()
  private readonly hinges = new Map<string, GameHingePlayback>()
  private readonly trueBranches = new Map<string, Set<string>>()
  private overlapActors: readonly string[]
  private readonly disabledSolids = new Set<string>()
  private readonly consumed = new Set<string>()
  private readonly gameData: GameBehaviorConfiguration['gameData']
  private readonly maxHealth: number
  private playerHealth: number
  private completions: DoorCompletion[] = []
  private request?: GameLevelRequest
  private pendingFlow?: GameBehaviorFlowRequest

  constructor(level: Level, configuration: GameBehaviorConfiguration, executable?: GameBehaviorExecutable,
    bindings?: ReadonlyMap<string, BoundGameBehavior>, parameters?: GameBehaviorBindingLevel['parameters']) {
    this.engine = executable?.engine ?? gameBehaviorReferenceEngine
    this.exits = new Map(level.exits.map(exit => [exit.id, { ...exit }] as const))
    this.bindingLevel = { entities: level.entities.map(({ id, components }) => ({ id, components })), exits: Array.from(this.exits.values()), parameters }
    this.bindings = bindings ?? compileGameBehaviors(this.bindingLevel, configuration, executable?.programs)
    this.gameData = configuration.gameData
    this.overlapActors = this.getOverlapActorIds()
    if (executable?.audioAssetIds) this.audioAssetIds = new Set(executable.audioAssetIds)
    this.maxHealth = configuration.maxHealth ?? 100
    this.playerHealth = configuration.initialHealth ?? this.maxHealth
    if (!Number.isFinite(this.maxHealth) || this.maxHealth <= 0 || !Number.isFinite(this.playerHealth)
      || this.playerHealth < 0 || this.playerHealth > this.maxHealth) throw new Error('Invalid initial Game Health or Maximum Health.')
    if (configuration.initialConsumed !== undefined && (!Array.isArray(configuration.initialConsumed)
      || configuration.initialConsumed.some(id => typeof id !== 'string'))) throw new Error('Invalid Game pickup checkpoint IDs.')
    for (const id of configuration.initialConsumed ?? []) {
      const graph = this.bindings.get(id)?.graph
      if (graph?.instructions.some(node => node.type === 'heal')) this.consumed.add(id)
    }
  }

  get health(): number { return this.playerHealth }
  get data() { return this.gameData?.snapshot }
  /** Test whether this world's bound Actor handles HUD activations. */
  acceptsHudCommand(actorId: string): boolean { return this.bindings.get(actorId)?.graph.entries.hudCommand !== undefined }
  get levelRequest(): GameLevelRequest | undefined { return this.request }
  /** Inspect the first committed Flow request without acknowledging it. */
  get flowRequest(): GameBehaviorFlowRequest | undefined { return this.pendingFlow }
  /** Copy the currently consumed pickups in stable order for checkpoint capture. */
  get consumedEntityIds(): readonly string[] { return Array.from(this.consumed).sort() }

  /** Return the executable revision of a graph currently bound in this world. */
  graphRevision(graphId: string): string | undefined {
    const graph = Array.from(this.bindings.values()).find(binding => binding.graph.id === graphId)?.graph
    return graph && gameBehaviorProgramRevision(graph)
  }

  /** Stage only the selected graph against immutable bindings, then swap every
   * affected Actor together. The caller is responsible for the tick boundary. */
  reloadGraph(graph: GameBehaviorGraph, supportsSolid: (entityId: string) => boolean,
    assertBinding?: (entityId: string, program: GameBehaviorProgram) => void): string {
    const bound = Array.from(this.bindings.values())
    const affected = bound.filter(binding => binding.graph.id === graph.id)
    if (affected.length === 0) throw new GameBehaviorCompileError(graph.id, 'The graph has no Actor binding in the running world.')
    const replacement = compileGameBehaviors(this.bindingLevel, { graphs: [graph], bindings: affected.map(item => item.binding), gameData: this.gameData })
    const program = replacement.get(affected[0].binding.entityId)!.graph
    const audio = this.audioAssetIds ?? new Set(Array.from(new Set(bound.map(item => item.graph))).flatMap(item =>
      item.instructions.flatMap(instruction => instruction.type === 'playSound' ? [instruction.assetId] : [])))
    const actorSources = new Map(this.bindingLevel.entities.map(entity => [entity.id,
      entity.components?.find(component => component.type === 'visual2d')?.compositionId ?? null]))
    const actors = affected.map(({ binding: { entityId } }) => ({ entityId, compositionId: actorSources.get(entityId),
      switchOn: this.switches.has(entityId), colliderDisabled: this.disabledSolids.has(entityId),
      consumed: this.consumed.has(entityId), doorNodeId: this.doors.get(entityId)?.nodeId ?? this.hinges.get(entityId)?.nodeId }))
    assertBehaviorReloadCompatible(affected[0].graph, program, actors, audio, supportsSolid)
    for (const { entityId } of actors) assertBinding?.(entityId, program)
    const revision = gameBehaviorProgramRevision(program)
    this.bindings = new Map(Array.from(this.bindings, ([id, item]) => [id, replacement.get(id) ?? item]))
    this.overlapActors = this.getOverlapActorIds()
    for (const { entityId } of actors) {
      const conditions = this.trueBranches.get(entityId)
      if (conditions) this.trueBranches.set(entityId, new Set(Array.from(conditions).filter(id => program.nodeIds.includes(id))))
    }
    this.audioAssetIds = audio
    return revision
  }

  /** Acknowledge a pending host request, for example after failed staging. */
  takeLevelRequest(): GameLevelRequest | undefined {
    const request = this.request
    this.request = undefined
    return request
  }

  /** Acknowledge the pending Flow request after the world completes its tick. */
  takeFlowRequest(): GameBehaviorFlowRequest | undefined {
    const request = this.pendingFlow
    this.pendingFlow = undefined
    return request
  }

  /** Include fixed solids until an authored invocation disables or consumes their actor. */
  isSolid(id: string): boolean { return !this.disabledSolids.has(id) && !this.consumed.has(id) }

  /** A consumed pickup stays absent for the lifetime of this Level session. */
  isConsumed(id: string): boolean { return this.consumed.has(id) }

  /** Absolute Construction hinge angle in parent-space degrees. */
  hingeAngle(id: string): number | undefined { return this.hinges.get(id)?.angle }

  /** Return detached progress and display angle without modifying the physics pose. */
  doorPose(id: string): { doorProgress: number; doorAngleDegrees: number } | undefined {
    const door = this.doors.get(id)
    if (!door) return undefined
    const u = door.position / door.duration
    return { doorProgress: u, doorAngleDegrees: door.angle * u * u * (3 - 2 * u) }
  }

  /** Dispatch the previous tick's completions, then current contacts and
   * interaction edges, then this tick's bound Timeline Event crossings. All
   * invocations use the already solved pose. Nodes do not dispatch recursively.
   */
  tick(
    tick: number, input: readonly GameEvent[], overlapping: ReadonlySet<string>,
    solidRejection: (entityId: string, enabled: boolean) => string | undefined,
    debug?: GameBehaviorDebugger,
    points?: GameBehaviorPoints,
    motion?: GameAssemblyMotion,
    prepareIK?: GameBehaviorTickContext['prepareIK'],
    animationEvents?: readonly GameAnimationEvent[],
    hudInput?: { readonly actorId: string; readonly commands: readonly string[] },
  ): GameBehaviorEvent[] {
    const output: GameBehaviorEvent[] = []
    const completions = this.completions
    this.completions = []
    const instructions = new Map<string, number>()
    const context = { overlapping, solidRejection, points, motion, prepareIK }
    let invocations = 0
    const dispatch = (type: GameBehaviorEntry, entityId: string, marker?: GameTimelineMarkerEvent, hudCommand?: string) => {
      const bound = this.bindings.get(entityId)
      const entry = marker ? bound?.graph.animationEvents?.find(route => route.compositionId === marker.compositionId
        && route.timelineId === marker.timelineId && route.eventId === marker.eventId)?.target : bound?.graph.entries[type]
      if (!bound || entry === undefined || this.consumed.has(entityId)) return
      if (++invocations > maxInvocationsPerTick) {
        if (invocations === maxInvocationsPerTick + 1) {
          const message = 'Game behavior tick budget exceeded.'
          output.push({ kind: 'fault', tick, entityId, graphId: bound.graph.id, nodeId: bound.graph.nodeIds[entry], message })
          if (debug?.observes(bound.graph.id)) debug.record(bound.graph, { tick, entityId, entry: type, invocation: invocations,
            ...(marker && { timelineEvent: marker }) }, [], { pc: entry, message })
        }
        return
      }
      const remaining = instructions.get(bound.graph.id) ?? maxInstructionsPerGraphTick
      if (remaining < 0) return
      const observed = debug?.observes(bound.graph.id) ? { debugger: debug, invocation: invocations, marker } : undefined
      const executed = this.invoke(type, entry, entityId, tick, bound, remaining, context, output, observed, hudCommand)
      instructions.set(bound.graph.id, executed === undefined ? -1 : remaining - executed)
    }
    for (const completion of completions) {
      const owner = completion.hinge ? this.hinges : this.doors
      if (owner.get(completion.entityId)?.revision === completion.revision) dispatch(completion.type, completion.entityId)
    }
    for (const event of input) {
      if (event.type === 'interact') continue
      dispatch(event.type, event.targetId)
      if (event.type === 'exit') this.trueBranches.delete(event.targetId)
    }
    for (const id of this.overlapActors) if (overlapping.has(id)) dispatch('overlap', id)
    for (const event of input) if (event.type === 'interact') dispatch(event.type, event.targetId)
    for (const event of animationEvents ?? []) {
      if (event.type === 'timelineEvent' && event.tick === tick) dispatch('timelineEvent', event.actorId, event)
    }
    for (const command of hudInput?.commands ?? []) dispatch('hudCommand', hudInput!.actorId, undefined, command)
    this.doors.forEach((current, entityId) => {
      if (!current.direction || current.changedAt === tick) return
      const position = current.position + current.direction
      const atEndpoint = position === 0 || position === current.duration
      const door: DoorState = { ...current, position, direction: atEndpoint ? 0 : current.direction }
      this.doors.set(entityId, door)
      if (atEndpoint) this.completeDoor(entityId, door, tick, output)
    })
    this.hinges.forEach((current, entityId) => {
      const next = advanceGameHinge(current, tick)
      if (next === current) return
      this.hinges.set(entityId, next)
      if (next.settled) this.completeMotion(entityId, next.opening, next.revision, true, tick, output)
    })
    return output
  }

  /** Stage and publish one acyclic invocation. Its diagnostics identify the
   * first rejected node. Earlier unpublished effects from that invocation are
   * discarded on failure, including sound and host requests. A missing count
   * signals that this program exhausted its shared budget for the current tick.
   */
  private invoke(
    entry: GameBehaviorEntry, start: number, entityId: string, tick: number, bound: BoundGameBehavior, budget: number,
    { overlapping, solidRejection, points, motion, prepareIK }: GameBehaviorTickContext,
    output: GameBehaviorEvent[],
    debug?: { readonly debugger: GameBehaviorDebugger; readonly invocation: number; readonly marker?: GameTimelineMarkerEvent },
    hudCommand?: string,
  ): number | undefined {
    const { binding, graph } = bound
    const local: GameBehaviorEvent[] = []
    const writes = new Map<string, GameParameterValue>()
    const dataWrites = new Map<string, GameDataValue>()
    const committed = this.parameterWrites.get(entityId)
    const parameters = this.bindingLevel.parameters?.get(entityId)
    const readParameter = (input: string): GameParameterValue => {
      const id = boundGameParameterId(binding, input)
      if (writes.has(id)) return writes.get(id)!
      if (committed?.has(id)) return committed.get(id)!
      const parameter = parameters?.find(item => item.field.id === id)
      if (!parameter) throw new Error(`Actor parameter ${id} is unavailable.`)
      return parameter.value
    }
    const resolveLiteral = (input: string, value: GameParameterValue): GameParameterValue =>
      typeof value === 'string' && parameters?.some(item => item.field.id === boundGameParameterId(binding, input)
        && item.field.type === 'actor') ? boundGameActorLiteral(binding, value) : value
    const goals: ((issuedTick: number) => void)[] = []
    const initialDoor = this.doors.get(entityId)
    let door = initialDoor
    const initialHinge = this.hinges.get(entityId)
    let hinge = initialHinge
    let branches: Set<string> | undefined
    let switchOn = this.switches.has(entityId)
    let solid = !this.disabledSolids.has(entityId)
    let consumed = false
    let health = this.playerHealth
    let request = this.request
    let flow = this.pendingFlow
    let currentPc = start
    let visited = 0
    const operations: GameBehaviorObservedOperation[] | undefined = debug ? [] : undefined
    const spend = (nodeId: string) => {
      if (visited >= budget) throw new GameBehaviorBudgetFault(nodeId, 'Game behavior instruction budget exceeded.')
      visited++
    }
    const data = graph.version === 2 ? createGameBehaviorDataEvaluator(graph, entityId, points, spend,
      operations && ((nodeId, value) => operations.push({ nodeId, value })), initialHinge?.angle, readParameter, resolveLiteral) : undefined
    const host = (pc: number): GameBehaviorHostStep => {
      currentPc = pc
      const nodeId = graph.nodeIds[pc]
      spend(nodeId)
      operations?.push(pc)
      const node = graph.instructions[pc]
      if (node.type === 'branchSwitch') {
        const switchId = node.switchId ?? binding.switchId!
        const active = switchId === entityId ? switchOn : this.switches.has(switchId)
        return active ? 1 : 0
      }
      if (node.type === 'branchDoorOpen') {
        const open = door && door.position === door.duration && !door.direction || hinge?.opening && hinge.settled
        return open ? 1 : 0
      }
      if (node.type === 'branchCondition') {
        const isTrue = data!.condition(node.condition)
        if (node.mode === 'true') return isTrue ? 1 : 0
        branches ??= new Set(this.trueBranches.get(entityId))
        const rising = isTrue && !branches.has(nodeId)
        if (isTrue) branches.add(nodeId)
        else branches.delete(nodeId)
        return rising ? 1 : 0
      }
      if (node.type === 'branchHudCommand') return hudCommand === node.portId ? 1 : 0
      switch (node.type) {
        case 'emitHudEvent':
          local.push({ kind: 'hudSignal', tick, entityId, portId: node.portId })
          break
        case 'setGameData': {
          if (!this.gameData) throw new Error('Game Data is unavailable.')
          const value = this.gameData.stage(dataWrites, node.fieldId, node.operation, node.value)
          local.push({ kind: 'gameData', tick, entityId, fieldId: node.fieldId, value })
          break
        }
        case 'setParameter': {
          const id = boundGameParameterId(binding, node.parameterId)
          const parameter = parameters?.find(item => item.field.id === id)
          if (!parameter?.field.writable || parameter.linked) {
            throw new Error(`Actor parameter ${node.parameterId} is read-only or missing.`)
          }
          const value = node.input === undefined ? resolveLiteral(node.parameterId, node.value) : data?.read(node.input)
          if (!isGameParameterValue(parameter.field, value)) throw new Error(`Value is incompatible with Actor parameter ${node.parameterId}.`)
          writes.set(id, value)
          data?.invalidate()
          local.push({ kind: 'parameter', tick, entityId, parameterId: id, value })
          break
        }
        case 'toggleSwitch':
          switchOn = !switchOn
          local.push({ kind: 'switch', tick, entityId, value: switchOn })
          break
        case 'moveDoor': {
          const next = changeDoorDirection(door, node, graph.nodeIds[pc], tick)
          if (door !== next) local.push({ kind: 'doorStarted', tick, entityId, revision: next.revision })
          door = next
          break
        }
        case 'moveHinge': {
          const geometry = motion?.hinge(entityId)
          if (!geometry) throw new Error('Move Hinge requires a prepared Construction hinge.')
          const next = startGameHinge(hinge, geometry, node.mode, node.durationTicks, nodeId, tick)
          if (hinge !== next) local.push({ kind: 'doorStarted', tick, entityId, revision: next.revision })
          hinge = next
          break
        }
        case 'setCollider': {
          const failure = solidRejection(entityId, node.enabled)
          if (failure) throw new Error(failure)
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
          if (request || (entry !== 'enter' && entry !== 'timelineEvent' && !(entry === 'doorOpened' && overlapping.has(entityId)))) break
          const exit = this.exits.get(node.exitId ?? binding.exitId!)!
          request = { tick, entityId, levelId: exit.levelId, spawnId: exit.spawnId }
          local.push({ kind: 'levelRequest', ...request })
          break
        }
        case 'setIKTarget':
        case 'clearIKTarget':
          if (!prepareIK) throw new Error('A prepared Game IK Controller is required.')
          goals.push(prepareIK(node.actorId ?? entityId, node.type === 'clearIKTarget',
            node.type === 'setIKTarget' ? node.target : undefined, node.chainId))
          break
        case 'pauseGame':
        case 'finishGame':
          if (!flow) {
            const location = { tick, entityId, graphId: graph.id, nodeId }
            flow = node.type === 'finishGame' ? { ...location, action: 'finish', outcome: node.outcome } : { ...location, action: 'pause' }
            local.push({ kind: 'flowRequest', ...flow })
          }
          break
      }
      return node.type === 'heal' && !consumed ? 2 : 0
    }
    const fault = (message: string, pc: number, nodeId?: string) => {
      const address = graph.nodeIds[pc] !== undefined ? pc : currentPc
      output.push({ kind: 'fault', tick, entityId, graphId: graph.id, nodeId: nodeId ?? graph.nodeIds[address], message })
      if (debug && operations) {
        const dataId = graph.version === 2 && nodeId && graph.dataNodeIds.includes(nodeId) ? nodeId : undefined
        debug.debugger.record(graph, { tick, entityId, entry, invocation: debug.invocation,
          ...(debug.marker && { timelineEvent: debug.marker }) }, operations, { pc: address, message, nodeId: dataId })
      }
    }
    try {
      const result = this.engine.run(graph, start, budget, host)
      if (result.kind === 'budget') {
        fault('Game behavior instruction budget exceeded.', result.pc)
        return undefined
      }
      if (result.kind === 'invalid') {
        fault('Invalid Game behavior instruction.', result.pc)
        return visited
      }
    } catch (error) {
      fault(error instanceof Error ? error.message : String(error), currentPc, error instanceof GameBehaviorDataFault ? error.nodeId : undefined)
      return error instanceof GameBehaviorBudgetFault ? undefined : visited
    }
    if (switchOn) this.switches.add(entityId)
    else this.switches.delete(entityId)
    if (solid) this.disabledSolids.delete(entityId)
    else this.disabledSolids.add(entityId)
    if (consumed) this.consumed.add(entityId)
    if (door && door !== initialDoor) this.doors.set(entityId, door)
    if (hinge && hinge !== initialHinge) this.hinges.set(entityId, hinge)
    if (branches) this.trueBranches.set(entityId, branches)
    this.playerHealth = health
    this.request = request
    this.pendingFlow = flow
    if (writes.size) {
      const next = new Map(committed)
      writes.forEach((value, id) => next.set(id, value))
      this.parameterWrites.set(entityId, next)
    }
    this.gameData?.commit(dataWrites)
    goals.forEach(commit => commit(tick))
    output.push(...local)
    if (door && door !== initialDoor && !door.direction) this.completeDoor(entityId, door, tick, output)
    if (hinge && hinge !== initialHinge && hinge.settled) this.completeMotion(entityId, hinge.opening, hinge.revision, true, tick, output)
    if (debug && operations) debug.debugger.record(graph, { tick, entityId, entry, invocation: debug.invocation,
      ...(debug.marker && { timelineEvent: debug.marker }) }, operations)
    return visited
  }

  /** Publish one animation completion and enqueue a later graph invocation. */
  private completeDoor(entityId: string, door: DoorState, tick: number, output: GameBehaviorEvent[]): void {
    this.completeMotion(entityId, door.position > 0, door.revision, false, tick, output)
  }

  /** Emit one endpoint and queue its separate behavior invocation. */
  private completeMotion(entityId: string, open: boolean, revision: number, hinge: boolean, tick: number, output: GameBehaviorEvent[]): void {
    const type = open ? 'doorOpened' : 'doorClosed'
    this.completions.push({ entityId, type, revision, hinge })
    output.push({ kind: type, tick, entityId, revision })
  }

  /** Index overlap subscribers once per revision for stable per-tick dispatch. */
  private getOverlapActorIds(): string[] {
    return Array.from(this.bindings).flatMap(([id, bound]) => bound.graph.entries.overlap === undefined ? [] : [id]).sort()
  }
}

/** Start or reverse progress in integer ticks. Reversal preserves the current
 * pose and reuses the original duration. Zero duration snaps to the endpoint.
 */
function changeDoorDirection(
  door: DoorState | undefined, node: { mode: 'openOnce' | 'toggle'; durationTicks: number; openAngleDegrees: number }, nodeId: string, tick: number,
): DoorState {
  if (door && node.mode === 'openOnce') return door
  const duration = door?.duration ?? Math.max(1, node.durationTicks)
  const position = door?.position ?? 0
  const opening = door?.direction ? door.direction < 0 : position === 0
  return {
    nodeId: door?.nodeId ?? nodeId,
    duration,
    position: node.durationTicks === 0 ? opening ? duration : 0 : position,
    direction: node.durationTicks === 0 ? 0 : opening ? 1 : -1,
    angle: door?.angle ?? node.openAngleDegrees,
    changedAt: tick,
    revision: (door?.revision ?? 0) + 1,
  }
}
