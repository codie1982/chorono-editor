import { describe, expect, it } from 'vitest'
import { emptyScene, newTimeline } from '../../defaults'
import type { ChronoScene, StateMachineDefinition } from '../../types'
import { GameAnimationBindingError, gameAnimationSpeedCandidates, preferredGameAnimationSpeed,
  resolveGameAnimationBinding, resolveGameAnimationMachine } from './animationBinding'

const sourceMachine: StateMachineDefinition = {
  id: 'locomotion', name: 'Locomotion', initialStateId: 'idle',
  states: [{ id: 'idle', name: 'Idle', timelineId: 'idle-clip' }, { id: 'run', name: 'Run', timelineId: 'run-clip' }],
  transitions: [{ id: 'running', from: 'idle', to: 'run', guard: { param: 'speed', op: '>', value: 10 }, blendMs: 120 }],
}
const binding = { stateMachineId: 'locomotion', speedParameterId: 'speed' }

/** Author identifiable timeline and parameter sources without editor state. */
function composition(): ChronoScene {
  return { ...emptyScene(), stateMachines: [sourceMachine],
    parameters: [{ id: 'speed', name: 'Movement in units/s', type: 'number', defaultValue: 0 },
      { id: 'other', name: 'Speed', type: 'string', defaultValue: '12' }],
    timelines: [{ ...newTimeline(), id: 'idle-clip' }, { ...newTimeline(), id: 'run-clip' }],
  }
}

describe('Game Animation Controller admission', () => {
  it('resolves stable IDs to the current source machine and numeric parameter', () => {
    const scene = composition()
    expect(resolveGameAnimationBinding(scene, binding)).toEqual({ machine: sourceMachine, speedParameterId: 'speed' })
    expect(resolveGameAnimationBinding(scene, binding).machine).toBe(sourceMachine)
  })

  it('admits a source with boolean guards while its Actor binding still needs numeric Speed', () => {
    const scene = composition()
    const machine = { ...sourceMachine, transitions: [{ ...sourceMachine.transitions[0],
      guard: { param: 'ready', op: '==' as const, value: true } }] }
    const standalone = { ...scene, stateMachines: [machine],
      parameters: [{ id: 'ready', name: 'Ready', type: 'boolean' as const, defaultValue: true }] }
    expect(resolveGameAnimationMachine(standalone, machine.id)).toBe(machine)
    expect(() => resolveGameAnimationBinding(standalone, { ...binding, speedParameterId: 'ready' }))
      .toThrow(expect.objectContaining({ field: 'speedParameterId' }))
  })

  it('prefers a unique guarded numeric parameter and leaves ambiguous previews to the user', () => {
    const scene = composition()
    const entry = (id: string, defaultValue = 0) => ({ id, name: id, type: 'number' as const, defaultValue })
    const candidates = gameAnimationSpeedCandidates({ ...scene, parameters: [...scene.parameters, entry('cadence'),
      entry('invalid', Infinity), entry('ambiguous'), { ...scene.parameters[1], id: 'ambiguous' }] })
    expect(candidates.map(parameter => parameter.id)).toEqual(['speed', 'cadence'])
    expect(preferredGameAnimationSpeed(sourceMachine, candidates)).toBe('speed')
    expect(preferredGameAnimationSpeed({ ...sourceMachine, transitions: [] }, candidates)).toBeUndefined()
    const twoGuards = { ...sourceMachine, transitions: [...sourceMachine.transitions, { ...sourceMachine.transitions[0],
      id: 'cadence-edge', guard: { param: 'cadence', op: '>' as const, value: 1 } }] }
    expect(preferredGameAnimationSpeed(twoGuards, candidates)).toBeUndefined()
    expect(preferredGameAnimationSpeed(sourceMachine, candidates.slice(1))).toBe('cadence')
  })

  it('identifies blank drafts, stale machine IDs and nonnumeric Speed bindings', () => {
    for (const stateMachineId of ['', 'old-machine']) {
      expect(() => resolveGameAnimationBinding(composition(), { ...binding, stateMachineId }))
        .toThrow(expect.objectContaining({ field: 'stateMachineId' }))
    }
    expect(() => resolveGameAnimationBinding(composition(), { ...binding, speedParameterId: 'other' }))
      .toThrow(expect.objectContaining({ field: 'speedParameterId' }))
  })

  it('reports the exact missing timeline or layer target in the selected machine', () => {
    const scene = composition()
    const [idle, run] = scene.timelines
    expect(() => resolveGameAnimationBinding({ ...scene, timelines: [idle] }, binding)).toThrow(/Run \(run\) uses timeline run-clip/)
    const invalidTrack = { target: 'layers.deleted.transform.x', keyframes: [] }
    expect(() => resolveGameAnimationBinding({ ...scene, timelines: [idle, { ...run, tracks: [invalidTrack] }] }, binding))
      .toThrow(/layer for track layers.deleted.transform.x is missing/)
  })

  it('rejects stale guard references and event-triggered transitions before playback', () => {
    const scene = composition()
    const [transition] = sourceMachine.transitions
    const eventMachine = { ...sourceMachine, transitions: [{ ...transition, trigger: 'click' }] }
    const staleMachine = { ...sourceMachine, transitions: [{ ...transition, guard: { ...transition.guard!, param: 'deleted' } }] }
    expect(() => resolveGameAnimationBinding({ ...scene, stateMachines: [eventMachine] }, binding)).toThrow(GameAnimationBindingError)
    expect(() => resolveGameAnimationBinding({ ...scene, stateMachines: [staleMachine] }, binding)).toThrow(/running has an incompatible guard on parameter deleted/)
  })
})
