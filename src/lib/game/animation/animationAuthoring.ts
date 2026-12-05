import { newSceneParameter, newTimeline } from '../../defaults'
import { makeBatchCmd } from '../../editor/commands-batch'
import { makeAddParamCmd } from '../../editor/commands-interactive'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { makeAddSMStateCmd, makeAddSMTransitionCmd, makeAddStateMachineCmd, makeSetInitialStateCmd,
  makeUpdateSMStateCmd, makeUpdateSMTransitionCmd } from '../../editor/commands-statemachine'
import { makeAddTimelineCmd } from '../../editor/commands-timeline'
import type { BaseSMTransition, ChronoScene, ChronoSMState, SMGuard } from '../../types'
import type { ChronoSpeedBlend } from '../../types/statemachine-chorono'
import type { GameAnimationBinding } from '../types'
import { isGameSourceId } from '../validation'
import { resolveGameAnimationBinding, resolveGameAnimationMachine } from './animationBinding'

type StatePatch = Partial<Pick<ChronoSMState, 'name' | 'timelineId' | 'speed' | 'speedBlend'>>
type TransitionPatch = Partial<Pick<BaseSMTransition, 'guard' | 'priority' | 'blendMs'>>

export const DEFAULT_GAME_ANIMATION_BLEND_MS = 120
export const DEFAULT_GAME_ANIMATION_RUN_SPEED = 10
export const DEFAULT_GAME_ANIMATION_IDLE_SPEED = 6
export const DEFAULT_GAME_BLEND_SPEEDS = [0, 80, 200] as const

/** Requests write source records in the linked 2D scene. Omitted create IDs
 * allocate the requested clips and parameters in that scene. */
export type GameAnimationAuthoringEdit =
  | { kind: 'create'; name: string; idleTimelineId?: string; runTimelineId?: string; speedParameterId?: string;
    speedBlend?: { walkTimelineId?: string };
    jump?: { timelineId?: string; groundedParameterId?: string } }
  | GameAnimationSourceEdit

/** Edits on an existing 2D machine, shared by Actor and library documents. */
export type GameAnimationSourceEdit =
  | { kind: 'state'; stateId: string; patch: StatePatch }
  | { kind: 'initialState'; stateId: string }
  | { kind: 'transition'; transitionId: string; patch: TransitionPatch }
  | { kind: 'addState'; name: string; timelineId: string }
  | { kind: 'addTransition'; fromStateId: string; toStateId: string; guard?: SMGuard; priority?: number; blendMs?: number }

interface GameAnimationSourceResult {
  scene: ChronoScene
  stateId?: string
  transitionId?: string
}

export interface GameAnimationAuthoringResult extends GameAnimationSourceResult {
  binding: GameAnimationBinding
}

/** Stage an immutable candidate through the same commands used by the 2D
 * authoring surface. Validate playback before returning it. The project owner
 * publishes the 2D source and effective Actor binding in one history update.
 * Blend lengths are milliseconds and Speed guards use design units per second. */
export function applyGameAnimationEdit(scene: ChronoScene, binding: GameAnimationBinding | undefined,
  edit: GameAnimationAuthoringEdit, nextId = () => crypto.randomUUID()): GameAnimationAuthoringResult {
  if (edit.kind === 'create') return createController(scene, edit, reserveIds(scene, nextId))
  if (!binding) throw new Error('Choose an Animation Controller before editing its 2D source.')
  const result = editAnimationMachine(scene, binding.stateMachineId, edit, binding.speedParameterId, nextId)
  if (result.scene !== scene) resolveGameAnimationBinding(result.scene, binding)
  return { ...result, binding }
}

/** Edit the shared graph from its library document. The optional session
 * Speed provides the default guard for a new edge. With no Speed and no
 * explicit guard the edge is unconfigured until a guard is authored. */
export function applyGameAnimationSourceEdit(scene: ChronoScene, machineId: string, edit: GameAnimationSourceEdit,
  speedParameterId?: string, nextId = () => crypto.randomUUID()): ChronoScene {
  const result = editAnimationMachine(scene, machineId, edit, speedParameterId, nextId)
  if (result.scene !== scene) resolveGameAnimationMachine(result.scene, machineId)
  return result.scene
}

/** Apply the shared 2D editor command for the selected graph and preserve the
 * original scene for no-op edits. The calling scope validates its candidate. */
function editAnimationMachine(scene: ChronoScene, machineId: string, edit: GameAnimationSourceEdit, speedParameterId: string | undefined,
  nextId: () => string): GameAnimationSourceResult {
  const machines = scene.stateMachines?.filter(machine => machine.id === machineId) ?? []
  if (machines.length !== 1) throw new Error('The linked 2D State Machine must exist once in the composition.')
  const [machine] = machines
  const requireState = (id: string) => {
    const state = machine.states.find(candidate => candidate.id === id)
    if (!state) throw new Error('The selected State was removed from the linked 2D State Machine.')
    return state
  }
  let command: EditorCommand
  let stateId: string | undefined
  let transitionId: string | undefined
  switch (edit.kind) {
    case 'state': {
      const current = requireState(edit.stateId)
      const { name, timelineId } = edit.patch
      const patch: StatePatch = {}
      if (name !== undefined) patch.name = authoringName(name, 'State')
      if (timelineId !== undefined) patch.timelineId = timelineId
      if ('speed' in edit.patch) patch.speed = edit.patch.speed
      if ('speedBlend' in edit.patch) {
        const blend = edit.patch.speedBlend
        patch.speedBlend = blend && { version: blend.version, samples: blend.samples.map(sample => ({ ...sample }))
          .sort((a, b) => a.speed - b.speed) }
        if (patch.speedBlend) patch.timelineId = patch.speedBlend.samples[0]?.timelineId ?? current.timelineId
      }
      const keys = Object.keys(patch) as (keyof StatePatch)[]
      if (keys.every(key => key === 'speedBlend' ? sameSpeedBlend(patch.speedBlend, current.speedBlend) : patch[key] === current[key])) {
        return { scene }
      }
      command = makeUpdateSMStateCmd(machine.id, current.id, patch)
      break
    }
    case 'initialState':
      requireState(edit.stateId)
      if (machine.initialStateId === edit.stateId) return { scene }
      command = makeSetInitialStateCmd(machine.id, edit.stateId)
      break
    case 'transition': {
      const current = machine.transitions.find(transition => transition.id === edit.transitionId)
      if (!current) throw new Error('The selected Transition was removed from the linked 2D State Machine.')
      const keys = Object.keys(edit.patch) as (keyof TransitionPatch)[]
      if (keys.every(key => key === 'guard' ? sameGuard(edit.patch.guard, current.guard) : edit.patch[key] === current[key])) {
        return { scene }
      }
      const patch = edit.patch.guard ? { ...edit.patch, guard: { ...edit.patch.guard } } : edit.patch
      command = makeUpdateSMTransitionCmd(machine.id, current.id, patch)
      break
    }
    case 'addState':
      stateId = reserveIds(scene, nextId)()
      command = makeAddSMStateCmd(machine.id, { id: stateId, name: authoringName(edit.name, 'State'), timelineId: edit.timelineId })
      break
    case 'addTransition': {
      requireState(edit.fromStateId)
      requireState(edit.toStateId)
      if (edit.fromStateId === edit.toStateId) throw new Error('Choose two different States for the Transition.')
      transitionId = reserveIds(scene, nextId)()
      const guard = edit.guard ?? (speedParameterId === undefined ? undefined
        : { param: speedParameterId, op: '>=' as const, value: DEFAULT_GAME_ANIMATION_RUN_SPEED })
      command = makeAddSMTransitionCmd(machine.id, { id: transitionId, from: edit.fromStateId, to: edit.toStateId,
        ...(guard && { guard: { ...guard } }), blendMs: edit.blendMs ?? DEFAULT_GAME_ANIMATION_BLEND_MS, priority: edit.priority ?? 0 })
      break
    }
  }
  return { scene: command.execute(scene), stateId, transitionId }
}

/** Build grounded locomotion with shared 2D clips and guards. A Jump profile
 * borrows an existing clip or creates a non-looping clip to author in 2D. */
function createController(scene: ChronoScene, edit: Extract<GameAnimationAuthoringEdit, { kind: 'create' }>,
  allocateId: () => string): GameAnimationAuthoringResult {
  const name = authoringName(edit.name, 'Animation Controller')
  const commands: EditorCommand[] = []
  const createClip = (loop = true) => {
    const id = allocateId()
    commands.push(makeAddTimelineCmd({ ...newTimeline(), id, autoplay: false, loop }))
    return id
  }
  const idleTimelineId = edit.idleTimelineId ?? createClip()
  const runTimelineId = edit.runTimelineId ?? createClip()
  const speedBlend: ChronoSpeedBlend | undefined = edit.speedBlend && { version: 1,
    samples: [idleTimelineId, edit.speedBlend.walkTimelineId ?? createClip(), runTimelineId]
      .map((timelineId, index) => ({ timelineId, speed: DEFAULT_GAME_BLEND_SPEEDS[index] })) }
  const speedParameterId = edit.speedParameterId ?? allocateId()
  if (edit.speedParameterId === undefined) {
    commands.push(makeAddParamCmd({ ...newSceneParameter(), id: speedParameterId, name: 'Speed' }))
  }
  const idle: ChronoSMState = { id: allocateId(), name: speedBlend ? 'Grounded' : 'Idle', timelineId: idleTimelineId,
    ...(speedBlend && { speedBlend }) }
  const run: ChronoSMState | undefined = speedBlend ? undefined : { id: allocateId(), name: 'Run', timelineId: runTimelineId }
  const stateMachineId = allocateId()
  const states = run ? [idle, run] : [idle]
  const transitions = run ? [
    locomotionTransition(allocateId(), idle.id, run.id, { param: speedParameterId, op: '>=', value: DEFAULT_GAME_ANIMATION_RUN_SPEED }),
    locomotionTransition(allocateId(), run.id, idle.id, { param: speedParameterId, op: '<=', value: DEFAULT_GAME_ANIMATION_IDLE_SPEED }),
  ] : []
  const groundedParameterId = edit.jump && (edit.jump.groundedParameterId || allocateId())
  if (edit.jump && groundedParameterId) {
    if (!edit.jump.groundedParameterId) commands.push(makeAddParamCmd({ ...newSceneParameter('boolean'),
      id: groundedParameterId, name: 'Grounded', defaultValue: true }))
    const jump: ChronoSMState = { id: allocateId(), name: 'Jump', timelineId: edit.jump.timelineId ?? createClip(false) }
    const airborne: SMGuard = { param: groundedParameterId, op: '==', value: false }
    states.push(jump)
    transitions.push(locomotionTransition(allocateId(), idle.id, jump.id, airborne, 1))
    if (run) transitions.push(locomotionTransition(allocateId(), run.id, jump.id, { ...airborne }, 1))
    transitions.push(locomotionTransition(allocateId(), jump.id, idle.id, { param: groundedParameterId, op: '==', value: true }))
  }
  commands.push(makeAddStateMachineCmd({ id: stateMachineId, name, initialStateId: idle.id, states, transitions }))
  const candidate = makeBatchCmd('Create Animation Controller', commands).execute(scene)
  const binding = { stateMachineId, speedParameterId, ...(groundedParameterId && { groundedParameterId }) }
  resolveGameAnimationBinding(candidate, binding)
  return { scene: candidate, binding }
}

/** Compare authored point values so an unchanged draft adds no Undo step. */
function sameSpeedBlend(a?: ChronoSpeedBlend, b?: ChronoSpeedBlend): boolean {
  return a === b || !!a && !!b && a.version === b.version && Array.isArray(b.samples) && a.samples.length === b.samples.length
    && a.samples.every((point, index) => point.speed === b.samples[index]?.speed && point.timelineId === b.samples[index]?.timelineId)
}

/** Keep generated identities valid for portable Game references and distinct
 * from animation records already loaded from another authoring session. */
function reserveIds(scene: ChronoScene, nextId: () => string): () => string {
  const occupied = new Set([...scene.timelines, ...(scene.parameters ?? [])].map(record => record.id))
  for (const machine of scene.stateMachines ?? []) {
    occupied.add(machine.id)
    for (const record of [...machine.states, ...machine.transitions]) occupied.add(record.id)
  }
  return () => {
    const id = nextId()
    if (!isGameSourceId(id) || occupied.has(id)) throw new Error('Animation Controller identities must be valid and distinct.')
    occupied.add(id)
    return id
  }
}

/** Return a portable display name while leaving the record identity stable. */
function authoringName(value: string, field: string): string {
  const name = value.trim()
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error(`${field} requires a name from 1 to 120 characters.`)
  return name
}

/** Give the airborne guard priority when a speed change shares its tick. */
function locomotionTransition(id: string, from: string, to: string, guard: SMGuard, priority = 0): BaseSMTransition {
  return { id, from, to, guard, blendMs: DEFAULT_GAME_ANIMATION_BLEND_MS, priority }
}

/** Equivalent guard re-entry keeps the exact source revision for Undo. */
function sameGuard(first: SMGuard | undefined, second: SMGuard | undefined): boolean {
  return first === second || (!!first && !!second && first.param === second.param && first.op === second.op && first.value === second.value)
}
