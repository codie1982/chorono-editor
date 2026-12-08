import { describe, expect, it } from 'vitest'
import { emptyScene, newTimeline } from '../../defaults'
import { applyGameAnimationEdit, applyGameAnimationSourceEdit } from './animationAuthoring'
import { resolveGameAnimationBinding, resolveGameAnimationMachine } from './animationBinding'

/** Keep identities stable across assertions on the ordinary shared scene data. */
function ids() {
  let index = 0
  return () => `authored-${++index}`
}

describe('Game Animation Controller source authoring', () => {
  it('creates playable Idle and Run clips, a Speed parameter and one shared machine', () => {
    const source = emptyScene()
    const { scene, binding } = applyGameAnimationEdit(source, undefined, { kind: 'create', name: ' Locomotion ' }, ids())
    const { machine } = resolveGameAnimationBinding(scene, binding)
    const [idle, run] = machine.states
    expect(machine.name).toBe('Locomotion')
    expect(machine.initialStateId).toBe(idle.id)
    expect(machine.states.map(state => state.name)).toEqual(['Idle', 'Run'])
    expect(scene.layers).toBe(source.layers)
    expect(scene.timelines.slice(source.timelines.length)).toEqual([
      expect.objectContaining({ id: idle.timelineId, loop: true, autoplay: false, tracks: [] }),
      expect.objectContaining({ id: run.timelineId, loop: true, autoplay: false, tracks: [] }),
    ])
    expect(scene.parameters.slice(source.parameters.length)).toEqual([
      expect.objectContaining({ id: binding.speedParameterId, name: 'Speed', type: 'number', defaultValue: 0 }),
    ])
    expect(machine.transitions).toEqual([
      expect.objectContaining({ from: idle.id, to: run.id, guard: { param: binding.speedParameterId, op: '>=', value: 10 }, blendMs: 120 }),
      expect.objectContaining({ from: run.id, to: idle.id, guard: { param: binding.speedParameterId, op: '<=', value: 6 }, blendMs: 120 }),
    ])
    expect(source.stateMachines).toBeUndefined()
  })

  it('borrows existing clips and Speed and allows a second uniquely identified controller', () => {
    const clips = [newTimeline(), newTimeline()]
    const source = { ...emptyScene(), timelines: clips,
      parameters: [{ id: 'velocity', name: 'Motion', type: 'number' as const, defaultValue: 0 }] }
    const nextId = ids()
    const edit = { kind: 'create' as const, name: 'Locomotion', idleTimelineId: clips[0].id, runTimelineId: clips[1].id,
      speedParameterId: 'velocity' }
    const first = applyGameAnimationEdit(source, undefined, edit, nextId)
    const second = applyGameAnimationEdit(first.scene, first.binding, edit, nextId)
    expect(second.scene.timelines).toBe(clips)
    expect(second.scene.parameters).toBe(source.parameters)
    expect(second.binding.speedParameterId).toBe('velocity')
    expect(second.binding.stateMachineId).not.toBe(first.binding.stateMachineId)
    expect(second.scene.stateMachines?.[0]).toBe(first.scene.stateMachines?.[0])
    expect(resolveGameAnimationBinding(second.scene, second.binding).machine.states.map(state => state.timelineId))
      .toEqual(clips.map(clip => clip.id))
  })

  it('writes source fields and new nodes while retaining the same Game binding', () => {
    const nextId = ids()
    const created = applyGameAnimationEdit(emptyScene(), undefined, { kind: 'create', name: 'Locomotion' }, nextId)
    const { scene, binding } = created
    const { machine } = resolveGameAnimationBinding(scene, binding)
    const [idle, run] = machine.states
    const transition = machine.transitions[0]
    const nextGuard = { ...transition.guard!, op: '>' as const, value: 12 }
    const adjusted = applyGameAnimationEdit(scene, binding, { kind: 'transition', transitionId: transition.id,
      patch: { blendMs: 240, priority: 2, guard: nextGuard } })
    const updated = resolveGameAnimationBinding(adjusted.scene, binding).machine
    expect(adjusted.binding).toBe(binding)
    expect(updated.states).toBe(machine.states)
    expect(updated.transitions[0]).toEqual({ ...transition, blendMs: 240, priority: 2, guard: nextGuard })
    expect(machine.transitions[0].blendMs).toBe(120)
    expect(applyGameAnimationEdit(adjusted.scene, binding, { kind: 'transition', transitionId: transition.id,
      patch: { blendMs: 240, guard: { ...nextGuard } } }).scene).toBe(adjusted.scene)

    const renamed = applyGameAnimationEdit(adjusted.scene, binding, { kind: 'state', stateId: run.id,
      patch: { name: 'Jog', timelineId: idle.timelineId, speed: 1.25 } })
    const extra = applyGameAnimationEdit(renamed.scene, binding, { kind: 'addState', name: 'Walk', timelineId: run.timelineId }, nextId)
    const linked = applyGameAnimationEdit(extra.scene, binding, { kind: 'addTransition', fromStateId: idle.id, toStateId: extra.stateId! }, nextId)
    const initial = applyGameAnimationEdit(linked.scene, binding, { kind: 'initialState', stateId: extra.stateId! })
    const finished = resolveGameAnimationBinding(initial.scene, binding).machine
    expect(finished.initialStateId).toBe(extra.stateId)
    expect(finished.states[1]).toEqual({ id: run.id, name: 'Jog', timelineId: idle.timelineId, speed: 1.25 })
    expect(finished.transitions[2]).toEqual(expect.objectContaining({ id: linked.transitionId, from: idle.id, to: extra.stateId }))
  })

  it('edits the shared source without authoring an Actor binding or a Speed parameter', () => {
    const nextId = ids()
    const { scene, binding } = applyGameAnimationEdit(emptyScene(), undefined, { kind: 'create', name: 'Shared' }, nextId)
    const { machine } = resolveGameAnimationBinding(scene, binding)
    const [idle, run] = machine.states
    const guard = { param: 'ready', op: '==' as const, value: true }
    const edge = { ...machine.transitions[0], guard }
    const params = [{ id: 'ready', name: 'Ready', type: 'boolean' as const, defaultValue: true }]
    const source = { ...scene, parameters: params, stateMachines: [{ ...machine, transitions: [edge] }] }
    const edited = applyGameAnimationSourceEdit(source, machine.id, { kind: 'transition', transitionId: edge.id, patch: { blendMs: 240 } })
    const linked = applyGameAnimationSourceEdit(edited, machine.id, { kind: 'addTransition', fromStateId: run.id, toStateId: idle.id }, undefined, nextId)
    const graph = resolveGameAnimationMachine(linked, machine.id)
    expect(linked.parameters).toBe(params)
    expect(linked.timelines).toBe(scene.timelines)
    expect(graph.transitions[0]).toMatchObject({ ...edge, blendMs: 240 })
    expect(graph.transitions[1]).toMatchObject({ from: run.id, to: idle.id, blendMs: 120 })
    expect(graph.transitions[1].guard).toBeUndefined()
    expect(source.stateMachines[0].transitions).toEqual([edge])
    expect(applyGameAnimationSourceEdit(linked, machine.id,
      { kind: 'transition', transitionId: edge.id, patch: { blendMs: 240 } })).toBe(linked)
    expect(() => applyGameAnimationSourceEdit(edited, machine.id,
      { kind: 'addTransition', fromStateId: run.id, toStateId: idle.id }, binding.speedParameterId, nextId))
      .toThrow(/incompatible guard/)
  })

  it('rejects missing source references, invalid fields and duplicate allocated IDs before publication', () => {
    const source = emptyScene()
    const { scene, binding } = applyGameAnimationEdit(source, undefined, { kind: 'create', name: 'Locomotion' }, ids())
    const { machine } = resolveGameAnimationBinding(scene, binding)
    expect(() => applyGameAnimationEdit(source, undefined, { kind: 'create', name: 'New', idleTimelineId: 'stale' }, ids()))
      .toThrow(/timeline stale/)
    expect(() => applyGameAnimationEdit(source, undefined, { kind: 'create', name: 'New' }, () => 'duplicate'))
      .toThrow(/identities/)
    expect(() => applyGameAnimationEdit(scene, binding, { kind: 'transition', transitionId: machine.transitions[0].id, patch: { blendMs: -1 } }))
      .toThrow(/nonnegative blend duration/)
    expect(() => applyGameAnimationEdit(scene, binding, { kind: 'initialState', stateId: 'stale' })).toThrow(/selected State was removed/)
    expect(resolveGameAnimationBinding(scene, binding).machine).toBe(machine)
  })
})
