import { emptyScene, newTimeline } from '@/lib/defaults'
import ScrubInput from '@/components/inputs/ScrubInput'
import { initHistory } from '@/lib/editor/history'
import { dispatchGameAnimationCommand, dispatchGameCommand, makeGameCommand, stepGameHistory } from '@/lib/editor/session/GameWorkspace'
import { applyGameAnimationEdit, applyGameAnimationSourceEdit } from '@/lib/game/animation/animationAuthoring'
import { setGameActorAnimationBinding } from '@/lib/game/componentAuthoring'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { GameAnimationControllerFields } from './GameAnimationControllerFields'
import { GameAnimationDocument, type GameAnimationDocumentRequest } from './GameAnimationDocument'
import type { GameSourceEdit } from './gameAuthoring'

const composition: ChronoScene = {
  ...emptyScene(),
  timelines: [{ ...newTimeline(), id: 'idle-clip', durationMs: 2000 }, { ...newTimeline(), id: 'run-clip', durationMs: 2000 }],
  parameters: [{ id: 'physics-speed', name: 'Speed', type: 'number', defaultValue: 0 }],
  stateMachines: [{ id: 'locomotion', name: 'Locomotion', initialStateId: 'idle',
    states: [{ id: 'idle', name: 'Idle', timelineId: 'idle-clip' }, { id: 'run', name: 'Run', timelineId: 'run-clip' }],
    transitions: [{ id: 'begin', from: 'idle', to: 'run', guard: { param: 'physics-speed', op: '>=', value: 10 }, blendMs: 120 },
      { id: 'stop', from: 'run', to: 'idle', guard: { param: 'physics-speed', op: '<=', value: 6 }, blendMs: 120 }],
  }],
}
const project: GameProjectSourceV1 = {
  version: 1, games: [{ id: 'game', name: 'Game', levelIds: ['level'], entryLevelId: 'level' }], definitions: [],
  levels: [{ id: 'level', name: 'Level', width: 960, height: 540, spawns: [], exits: [], entities: [{
    id: 'player', name: 'Player', transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
    components: [{ id: 'visual', type: 'visual2d', compositionId: 'hero' }],
  }] }],
}

/** Use actual Game history and the real fixed-tick animation sampler. */
function mountAnimationDocument(libraryComposition = composition) {
  const workspace = { current: null }
  const onOpenSource = vi.fn()
  const initialHistory = { ...initHistory(composition), workspace2D: { activeId: 'hero', scenes: [
    { id: 'hero' }, { id: 'library', history: initHistory(libraryComposition) },
  ] } }
  let history = dispatchGameCommand(initialHistory, makeGameCommand('Create Game', () => project))
  let request: GameAnimationDocumentRequest | undefined
  let renderer!: ReactTestRenderer
  let locked = false
  let nextId = 0
  const game = () => history.gameWorkspace!
  const source = () => game().present!
  const inLibrary = () => history.workspace2D!.scenes.find(scene => scene.id === 'library')!.history!.present

  const onEdit: GameSourceEdit = (label, update) => {
    history = dispatchGameCommand(history, makeGameCommand(label, update))
    renderer.update(render())
    return true
  }
  const render = () => {
    const level = source().levels[0]
    const compositions = new Map([['hero', history.present], ['library', inLibrary()]])
    return <>
      <GameAnimationControllerFields project={source()} level={level} actor={level.entities[0]} compositions={compositions}
        onEdit={onEdit} disabled={locked} canCreate onOpen={next => { request = next; renderer.update(render()) }} />
      {request && <GameAnimationDocument request={request} source={source()} workspace={workspace} compositions={compositions}
        onCreateSource={(compositionId, edit) => {
          let machineId: string | undefined
          history = dispatchGameAnimationCommand(history, compositionId, scene => {
            const result = applyGameAnimationEdit(scene, undefined, edit, () => `animation-${++nextId}`)
            machineId = result.binding.stateMachineId
            return result.scene
          })
          if (!machineId) throw new Error('The graph was not created.')
          request = { kind: 'source', compositionId, machineId }
          renderer.update(render())
          return true
        }}
        locked={locked} onEdit={(target, compositionId, edit, speedParameterId) => {
          if (target.kind === 'source') {
            if (edit.kind !== 'create') history = dispatchGameAnimationCommand(history, compositionId, scene =>
              applyGameAnimationSourceEdit(scene, target.machineId, edit, speedParameterId, () => `animation-${++nextId}`))
            renderer.update(render())
            return edit.kind !== 'create'
          }
          const binding = level.entities[0].components?.find(item => item.type === 'animationController2d')
          let result: ReturnType<typeof applyGameAnimationEdit>
          const command = edit.kind === 'create' ? makeGameCommand('Create Animation Controller', current =>
            setGameActorAnimationBinding(current!, level.id, 'player', result.binding, () => 'created-binding')) : undefined
          history = dispatchGameAnimationCommand(history, compositionId, scene => {
            result = applyGameAnimationEdit(scene, binding, edit, () => `animation-${++nextId}`)
            return result.scene
          }, command)
          renderer.update(render())
          return true
        }}
        onOpenSource={onOpenSource} onClose={() => { request = undefined; renderer.update(render()) }} />}
    </>
  }
  act(() => { renderer = create(render()) })
  const button = (label: string) => renderer.root.findAllByType('button')
    .find(item => item.props['aria-label'] === label || item.children.join('') === label)!
  const labeled = (label: string, tag: 'input' | 'select') => renderer.root.findAllByType('dialog')[0]
    .findAllByType('label').find(item => item.findAllByType('span')[0]?.children.join('') === label)!.findByType(tag)
  return {
    renderer, game, source, button, onOpenSource, composition: () => history.present, inLibrary,
    openSourceCard: () => act(() => {
      request = { kind: 'source', compositionId: 'library', machineId: 'locomotion', actor: { levelId: 'level', actorId: 'player' } }
      renderer.update(render())
    }),
    openSourceCreate: () => act(() => { request = { kind: 'create-source' }; renderer.update(render()) }),
    speedParameter: () => labeled('Preview Speed parameter', 'select').props.value,
    press: (label: string) => act(() => button(label).props.onClick({ currentTarget: { focus() {} } })),
    submit: () => act(() => renderer.root.findByType('form').props.onSubmit({ preventDefault() {} })),
    change: (label: string, value: string, tag: 'input' | 'select' = 'select') => act(() =>
      labeled(label, tag).props.onChange({ currentTarget: { value } })),
    scrub: (label: string, value: string) => {
      const input = renderer.root.findByProps({ 'aria-label': label })
      act(() => input.props.onChange({ currentTarget: { value } }))
      act(() => input.props.onBlur())
    },
    selectMachine: () => act(() => renderer.root.findAllByType('select')[0].props.onChange({ currentTarget: { value: 'locomotion' } })),
    undo: () => act(() => { history = stepGameHistory(history, 'undo'); renderer.update(render()) }),
    lock: () => act(() => { locked = true; renderer.update(render()) }),
    dispose: () => act(() => renderer.unmount()),
  }
}

it('creates a 2D graph from the library in one Undo and keeps the Actor untouched', () => {
  const archive = { ...emptyScene(), composition: { ...composition.composition, id: 'Library composition' } }
  const ui = mountAnimationDocument(archive)
  try {
    ui.openSourceCreate()
    const original = ui.game()
    expect(ui.button('Create Controller').props.disabled).toBe(true)
    ui.change('2D composition', 'hero')
    ui.change('Idle clip', 'idle-clip')
    ui.change('Physics Speed parameter', 'physics-speed')
    ui.change('2D composition', 'library')
    ui.change('Controller name', 'From Library', 'input')
    ui.submit()
    expect(ui.source()).toBe(original.present)
    expect(ui.game().past).toHaveLength(original.past.length + 1)
    expect(ui.inLibrary().stateMachines?.[0].name).toBe('From Library')
    expect(ui.inLibrary().stateMachines?.[0].states[0].timelineId).not.toBe('idle-clip')
    expect(ui.speedParameter()).toBe(ui.inLibrary().parameters[0].id)
    ui.undo()
    expect(ui.inLibrary()).toEqual(archive)
    expect(ui.source()).toBe(original.present)
  } finally { ui.dispose() }
})

it('opens an inactive 2D source independently, previews Speed and undoes its exact graph edit', () => {
  const library = { ...composition, composition: { ...composition.composition, id: 'Library composition' },
    parameters: [...composition.parameters, { id: 'phase', name: 'Phase', type: 'number' as const, defaultValue: 0 }] }
  const ui = mountAnimationDocument(library)
  try {
    const before = ui.game()
    ui.selectMachine()
    ui.press('Apply binding')
    const bound = ui.game()
    ui.openSourceCard()
    expect(ui.speedParameter()).toBe('physics-speed')
    const state = () => ui.renderer.root.findByProps({ 'data-game-animation-state': '' }).children.join('')
    ui.change('Preview Speed parameter', 'phase')
    ui.scrub('Preview Speed', '12')
    ui.press('Step')
    expect(state()).toBe('Idle')
    ui.change('Preview Speed parameter', 'physics-speed')
    ui.scrub('Preview Speed', '12')
    ui.press('Step')
    expect(state()).toBe('Run')
    expect(ui.game()).toBe(bound)

    ui.press('Select Speed ≥ 10 transition')
    ui.scrub('Blend Duration', '240')
    expect(ui.source()).toBe(bound.present)
    expect(ui.composition().stateMachines![0].transitions[0].blendMs).toBe(120)
    expect(ui.inLibrary().stateMachines![0].transitions[0].blendMs).toBe(240)
    ui.undo()
    expect(ui.inLibrary().stateMachines![0].transitions[0].blendMs).toBe(120)
    ui.press('Open 2D Source')
    expect(ui.onOpenSource).toHaveBeenCalledWith('library', 'locomotion', undefined)
    ui.undo()
    expect(ui.game().present).toBe(before.present)
  } finally { ui.dispose() }
})

it('edits and previews a shared source that only uses authored 2D parameters', () => {
  const machine = composition.stateMachines![0]
  const library: ChronoScene = { ...composition,
    parameters: [{ id: 'armed', name: 'Armed', type: 'boolean', defaultValue: true }],
    stateMachines: [{ ...machine, transitions: [
      { ...machine.transitions[0], guard: { param: 'armed', op: '==', value: true } },
    ] }],
  }
  const ui = mountAnimationDocument(library)
  try {
    ui.openSourceCard()
    expect(ui.renderer.root.findAllByProps({ 'aria-label': 'Preview Speed' })).toHaveLength(0)
    ui.press('Step')
    expect(ui.renderer.root.findByProps({ 'data-game-animation-state': '' }).children.join('')).toBe('Run')
    ui.press('Select Armed = true transition')
    ui.scrub('Blend Duration', '75')
    expect(ui.inLibrary().stateMachines![0].transitions[0].blendMs).toBe(75)
    expect(ui.source()).toEqual(project)
  } finally { ui.dispose() }
})

it('applies both IDs as one authoring change and opens the real source from the State Machine workbench', () => {
  const ui = mountAnimationDocument()
  try {
    const before = ui.game()
    ui.selectMachine()
    expect(ui.game()).toBe(before)
    expect(ui.renderer.root.findAllByType('select')[1].props.value).toBe('physics-speed')
    ui.press('Apply binding')
    expect(ui.game().past.length).toBe(before.past.length + 1)
    expect(ui.source().levels[0].entities[0].components[1]).toMatchObject({
      type: 'animationController2d', stateMachineId: 'locomotion', speedParameterId: 'physics-speed',
    })
    ui.press('Open Animation Controller')
    expect(ui.renderer.root.findAllByType('dialog')).toHaveLength(1)
    expect(ui.button('Select Speed ≥ 10 transition')).toBeTruthy()
    ui.press('Open 2D Source')
    expect(ui.onOpenSource).toHaveBeenCalledWith('hero', 'locomotion', undefined)
    expect(ui.renderer.root.findAllByType('dialog')).toHaveLength(0)
    ui.undo()
    expect(ui.source()).toEqual(project)
  } finally { ui.dispose() }
})

it('creates a linked controller with selected sources, authors the blend from Game and undoes both changes', () => {
  const ui = mountAnimationDocument()
  try {
    const before = ui.game()
    ui.press('Create Animation Controller…')
    ui.change('Controller name', 'Locomotion 2D', 'input')
    ui.change('Idle clip', 'idle-clip')
    ui.change('Run clip', 'run-clip')
    ui.change('Physics Speed parameter', 'physics-speed')
    expect(ui.game()).toBe(before)
    ui.submit()
    expect(ui.game().past).toHaveLength(before.past.length + 1)
    const id = ui.composition().stateMachines?.at(-1)?.id
    const machine = () => ui.composition().stateMachines?.find(item => item.id === id)
    expect(machine()?.name).toBe('Locomotion 2D')
    expect(ui.source().levels[0].entities[0].components?.at(-1)).toMatchObject({
      type: 'animationController2d', stateMachineId: id, speedParameterId: 'physics-speed',
    })
    ui.press('Select Speed ≥ 10 transition')
    ui.scrub('Blend Duration', '240')
    expect(machine()?.transitions[0].blendMs).toBe(240)
    expect(ui.game().past).toHaveLength(before.past.length + 2)
    ui.undo()
    expect(machine()?.transitions[0].blendMs).toBe(120)
    ui.undo()
    expect(ui.source()).toEqual(project)
    expect(machine()).toBeUndefined()
  } finally { ui.dispose() }
})

it('adds a State and an edge from the workbench and disables source authoring on lock', () => {
  const ui = mountAnimationDocument()
  try {
    ui.selectMachine()
    ui.press('Apply binding')
    ui.press('Open Animation Controller')
    ui.press('Add State')
    ui.change('New state name', 'Walk', 'input')
    ui.change('New state clip', 'run-clip')
    ui.submit()
    const machine = () => ui.composition().stateMachines?.[0]
    const walk = machine()?.states.find(state => state.name === 'Walk')
    expect(walk?.timelineId).toBe('run-clip')
    ui.press('Add Transition')
    ui.change('To State', walk!.id)
    ui.submit()
    expect(machine()?.transitions.at(-1)).toMatchObject({ from: 'idle', to: walk?.id, blendMs: 120 })
    ui.press('Select Speed ≤ 6 transition')
    ui.change('Guard operator', '<')
    ui.scrub('Guard value', '7.5')
    expect(machine()?.transitions.find(item => item.id === 'stop')?.guard).toEqual({ param: 'physics-speed', op: '<', value: 7.5 })
    ui.lock()
    expect(ui.button('Add State').props.disabled).toBe(true)
    expect(ui.button('Add Transition').props.disabled).toBe(true)
    expect(ui.button('Open 2D Source').props.disabled).toBe(true)
  } finally { ui.dispose() }
})

it('uses the owning window to capture a detached animation field scrub as one edit', () => {
  const ui = mountAnimationDocument()
  try {
    ui.selectMachine()
    ui.press('Apply binding')
    ui.press('Open Animation Controller')
    ui.press('Select Speed ≥ 10 transition')
    const numeric = ui.renderer.root.findAllByType(ScrubInput).find(input => input.props.fieldLabel === 'Blend Duration')!
    const wrapper = numeric.parent!
    const before = ui.game()
    class DetachedInput {
      readonly type = 'text'
      readonly classList = { contains: (value: string) => value === numeric.props.className }
      get ownerDocument() { return ownerDocument }
    }
    const ownerDocument = { activeElement: null, defaultView: { HTMLInputElement: DetachedInput } }
    const target = new DetachedInput()
    act(() => wrapper.props.onPointerDownCapture({ target, currentTarget: { ownerDocument }, button: 0, pointerId: 1 }))
    act(() => numeric.props.onChange(160))
    act(() => numeric.props.onChange(240))
    expect(ui.game()).toBe(before)
    act(() => wrapper.props.onPointerUpCapture({ pointerId: 1 }))
    expect(ui.game().past).toHaveLength(before.past.length + 1)
    expect(ui.composition().stateMachines?.[0].transitions[0].blendMs).toBe(240)
  } finally { ui.dispose() }
})

it('samples the selected machine at fixed preview ticks and displays actual blend weights and transition events', () => {
  const ui = mountAnimationDocument()
  try {
    ui.selectMachine()
    ui.press('Apply binding')
    const saved = ui.game()
    ui.press('Open Animation Controller')
    const state = () => ui.renderer.root.findByProps({ 'data-game-animation-state': '' }).children.join('')
    const tick = () => ui.renderer.root.findByProps({ 'data-game-animation-tick': '' }).children.join('')
    const weight = () => ui.renderer.root.findByProps({ 'data-game-animation-weight': 'to' }).props['data-weight']
    expect(state()).toBe('Idle')
    expect(tick()).toBe('0')
    const speed = ui.renderer.root.findByProps({ 'aria-label': 'Preview Speed' })
    act(() => speed.props.onChange({ currentTarget: { value: '10' } }))
    act(() => speed.props.onBlur())
    ui.press('Step')
    expect(state()).toBe('Run')
    expect(weight()).toBe(0)
    ui.press('Step')
    ui.press('Step')
    ui.press('Step')
    expect(tick()).toBe('4')
    expect(weight()).toBeCloseTo(50 / 120, 8)
    ui.press('State Trace')
    expect(ui.renderer.root.findAllByType('td').map(item => item.children.join(''))).toContain('Idle → Run')
    expect(ui.game()).toBe(saved)
  } finally { ui.dispose() }
})
