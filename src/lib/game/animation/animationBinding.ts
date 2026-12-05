import { parseTrackTarget } from '../../timeline/TrackTargetParser'
import type { ChronoScene, SceneParameter, SMGuard, StateMachineDefinition, Timeline } from '../../types'
import type { GameAnimationBinding } from '../types'
import { chronoStateTimelineIds } from '../../types/statemachine-chorono'
import { gameSpeedBlendIssue } from './speedBlendSource'

export type { GameAnimationBinding } from '../types'

/** Identify the binding field for the editor, Play and build diagnostics. */
export class GameAnimationBindingError extends Error {
  constructor(readonly field: keyof GameAnimationBinding, message: string) {
    super(message)
    this.name = 'GameAnimationBindingError'
  }
}

/** Resolve the current fixed-tick profile against one pinned Visual2D scene.
 * Blank or absent selections remain valid editor source and fail admission here.
 * The caller owns the scene lifetime. No graph, timeline or parameter is copied. */
export function resolveGameAnimationBinding(scene: ChronoScene, binding: GameAnimationBinding): {
  machine: StateMachineDefinition; speedParameterId: string; groundedParameterId?: string
} {
  const machine = requireGameAnimationMachine(scene, binding.stateMachineId)
  const speed = (scene.parameters ?? []).filter(parameter => parameter.id === binding.speedParameterId)
  if (speed.length !== 1 || !isNumericSpeed(speed[0])) {
    throw new GameAnimationBindingError('speedParameterId', 'Choose a numeric Speed parameter with a finite default in the linked composition.')
  }
  const { groundedParameterId } = binding
  if (groundedParameterId && !gameAnimationGroundedCandidates(scene).some(parameter => parameter.id === groundedParameterId)) {
    throw new GameAnimationBindingError('groundedParameterId', 'Choose a Boolean Grounded parameter in the linked composition.')
  }
  assertGameAnimationMachine(scene, machine)
  return { machine, speedParameterId: binding.speedParameterId, ...(groundedParameterId && { groundedParameterId }) }
}

/** Borrow a valid fixed-tick graph from its 2D owner. A standalone preview can
 * run with authored defaults before an Actor or Speed override is selected. */
export function resolveGameAnimationMachine(scene: ChronoScene, machineId: string): StateMachineDefinition {
  const machine = requireGameAnimationMachine(scene, machineId)
  assertGameAnimationMachine(scene, machine)
  return machine
}

/** Resolve source identity before evaluating Actor or graph capabilities. */
function requireGameAnimationMachine(scene: ChronoScene, machineId: string): StateMachineDefinition {
  const machines = scene.stateMachines?.filter(machine => machine.id === machineId) ?? []
  if (machines.length !== 1) {
    throw new GameAnimationBindingError('stateMachineId', machineId
      ? `2D State Machine ${machineId} must exist once in the linked composition.`
      : 'Choose a 2D State Machine in the linked composition.')
  }
  return machines[0]
}

/** Eligible Motion Speed overrides, ordered as in the shared source. An ID
 * duplicated by any parameter would be ambiguous when playback resolves it. */
export function gameAnimationSpeedCandidates(scene: ChronoScene): SceneParameter[] {
  return uniqueAnimationParameters(scene).filter(isNumericSpeed)
}

/** An optional Grounded override can target one unambiguous Boolean input. */
export function gameAnimationGroundedCandidates(scene: ChronoScene): SceneParameter[] {
  return uniqueAnimationParameters(scene).filter(parameter => parameter.type === 'boolean' && typeof parameter.defaultValue === 'boolean')
}

/** Duplicate IDs are ambiguous even when their authored types differ. */
function uniqueAnimationParameters(scene: ChronoScene): SceneParameter[] {
  const parameters = scene.parameters ?? []
  const counts = new Map<string, number>()
  for (const parameter of parameters) counts.set(parameter.id, (counts.get(parameter.id) ?? 0) + 1)
  return parameters.filter(parameter => counts.get(parameter.id) === 1)
}

/** Choose a session preview default only when the shared guard or the list of
 * eligible numeric parameters identifies exactly one candidate. */
export function preferredGameAnimationSpeed(machine: StateMachineDefinition, candidates: readonly SceneParameter[]): string | undefined {
  const guardedIds = new Set(machine.transitions.map(transition => transition.guard?.param))
  const guardedCandidates = candidates.filter(parameter => guardedIds.has(parameter.id))
  if (guardedCandidates.length === 1) return guardedCandidates[0].id
  return candidates.length === 1 ? candidates[0].id : undefined
}

/** The Speed override consumes a finite numeric 2D parameter. */
function isNumericSpeed(parameter: SceneParameter): boolean {
  return parameter.type === 'number' && Number.isFinite(parameter.defaultValue)
}

/** Validate the selected source machine's identities and pose dependencies.
 * This profile admits guard-driven transitions on fixed Game ticks. */
function assertGameAnimationMachine(scene: ChronoScene, machine: StateMachineDefinition): void {
  const fail = (reason: string): never => { throw new GameAnimationBindingError('stateMachineId', `${machine.name}: ${reason}`) }
  if (scene.triggers?.length) fail('the linked composition uses interactive Triggers. Choose a composition driven by State Machine guards.')
  const stateIds = new Set(machine.states.map(state => state.id))
  if (stateIds.size !== machine.states.length || stateIds.has('') || !stateIds.has(machine.initialStateId)) {
    fail('states require distinct identities and an existing initial state.')
  }
  const clips = new Map<string, Timeline>()
  const duplicateClips = new Set<string>()
  for (const timeline of scene.timelines) {
    if (clips.has(timeline.id)) duplicateClips.add(timeline.id)
    clips.set(timeline.id, timeline)
  }
  const layerIds = new Set(scene.layers.map(layer => layer.id))
  for (const state of machine.states) {
    if (state.speedBlend !== undefined) {
      const issue = gameSpeedBlendIssue(state.speedBlend, id => duplicateClips.has(id) ? undefined : clips.get(id))
      if (issue) fail(`${state.name} (${state.id}): ${issue}`)
    }
    for (const id of Array.from(new Set(chronoStateTimelineIds(state)))) {
      const reason = clipIssue(clips.get(id), duplicateClips.has(id), layerIds)
      if (reason) fail(`${state.name} (${state.id}) uses timeline ${id || '(empty)'}: ${reason}`)
    }
    if (state.speed !== undefined && (!Number.isFinite(state.speed) || state.speed <= 0)) {
      fail(`${state.name} (${state.id}) needs a positive finite playback speed.`)
    }
    if (state.entryActions?.length || state.exitActions?.length) fail(`${state.name} (${state.id}) uses State Machine actions unavailable in Game playback.`)
  }
  const transitions = new Set<string>()
  for (const transition of machine.transitions) {
    const { id, from, to, trigger, guard, blendMs, priority } = transition
    if (!id || transitions.has(id) || (from !== '*' && !stateIds.has(from)) || !stateIds.has(to)) {
      fail(`transition ${id || '(empty)'} needs a distinct identity and existing states.`)
    }
    transitions.add(id)
    if (trigger) fail(`transition ${id} needs a guard-driven Game input.`)
    if (blendMs !== undefined && (!Number.isFinite(blendMs) || blendMs < 0) || priority !== undefined && !Number.isFinite(priority)) {
      fail(`transition ${id} needs a finite priority and nonnegative blend duration in milliseconds.`)
    }
    if (guard && !isGameAnimationGuard(scene, guard)) fail(`transition ${id} has an incompatible guard on parameter ${guard.param}.`)
  }
}

/** Check duration and the existence of layer targets in an admitted clip. */
function clipIssue(timeline: Timeline | undefined, duplicate: boolean, layerIds: ReadonlySet<string>): string | undefined {
  if (!timeline || duplicate) return 'the timeline must exist once in the linked composition.'
  if (!Number.isFinite(timeline.durationMs) || timeline.durationMs <= 0) return 'the duration must be positive and finite in milliseconds.'
  const loopCount = timeline.loopCount ?? 0
  if (!Number.isSafeInteger(loopCount) || loopCount < 0) return 'loop count must be a nonnegative integer.'
  const cycles = timeline.loop ? Math.max(1, loopCount) : 1
  if (!Number.isFinite(timeline.durationMs * cycles * (timeline.pingPong ? 2 : 1))) return 'the loop duration must be finite.'
  if (timeline.events?.length) return 'authored timeline event markers require a Game event binding.'
  const missing = timeline.tracks.find(track => {
    const target = parseTrackTarget(track.target)
    return target?.entityType === 'layer' && !layerIds.has(target.entityId)
  })
  if (missing) return `the layer for track ${missing.target} is missing.`
}

/** Guard values use the same parameter IDs as the shared 2D runtime. */
function isGameAnimationGuard(scene: ChronoScene, guard: SMGuard): boolean {
  const parameters = (scene.parameters ?? []).filter(parameter => parameter.id === guard.param)
  if (parameters.length !== 1) return false
  const parameter = parameters[0]
  const op: string = guard.op
  if (parameter.type === 'number') {
    return Number.isFinite(parameter.defaultValue) && Number.isFinite(guard.value) && ['>', '<', '>=', '<=', '==', '!='].includes(op)
  }
  return (op === '==' || op === '!=') && typeof guard.value === (parameter.type === 'boolean' ? 'boolean' : 'string')
}
