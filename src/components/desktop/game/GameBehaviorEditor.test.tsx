import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { compileGameBehaviorProgram, GameBehaviorCompileError } from '@/lib/game/behavior'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { initHistory } from '@/lib/editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '@/lib/editor/session/GameWorkspace'
import { placeGameAssembly } from '@/lib/game/assembly'
import type { ChronoScene } from '@/lib/types/core'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import { GameBehaviorDocument, gameBehaviorDocumentEdit, type GameBehaviorDocumentRequest } from './GameBehaviorDocument'
import { GameBehaviorFields } from './GameBehaviorFields'
import type { GameSourceEdit } from './gameAuthoring'
import { useGamePreview } from './useGamePreview'

const project: GameProjectSourceV1 = {
  version: 1, games: [{ id: 'game', name: 'Game', levelIds: ['level'], entryLevelId: 'level' }], definitions: [],
  levels: [{ id: 'level', name: 'Level', width: 960, height: 540, spawns: [], exits: [], entities: [{
    id: 'actor', name: 'Actor', transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, components: [],
  }] }],
}

/** Exercise the real source command, undo history and accessible control labels. */
function mountBehavior(fixture = project, compositions?: ReadonlyMap<string, ChronoScene>) {
  let history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Game', () => fixture))
  const state = () => history.gameWorkspace!
  const source = () => state().present!
  let renderer!: ReactTestRenderer
  let documentRequest: GameBehaviorDocumentRequest | undefined
  let dockRevision = 0
  const workspace = { current: null }
  const edit: GameSourceEdit = (label, update) => {
    history = dispatchGameCommand(history, makeGameCommand(label, update))
    renderer.update(render())
    return true
  }
  const render = () => {
    const level = source().levels[0], entity = level.entities[0]
    return <>
      <GameBehaviorFields key={dockRevision} source={source()} level={level} entity={entity} resolvedEntity={entity} onEdit={edit} disabled={false}
        onOpenBehavior={request => { documentRequest = request; renderer.update(render()) }} />
      {documentRequest && <GameBehaviorDocument request={documentRequest} source={source()} compositions={compositions} workspace={workspace} onEdit={edit}
        onClose={() => { documentRequest = undefined; renderer.update(render()) }} />}
    </>
  }
  act(() => { renderer = create(render()) })
  const button = (name: string) => renderer.root.findAllByType('button')
    .find(item => item.props['aria-label'] === name || item.children.join('') === name)!
  const press = (name: string) => act(() => button(name).props.onClick({ detail: 0, currentTarget: { focus: vi.fn() } }))
  const playGraph = () => source().behaviorGraphs![0]
  /** Update a native-style field before committing its blur interaction. */
  const fill = (input: ReactTestInstance, value: string) => {
    act(() => input.props.onChange({ currentTarget: { value } }))
    act(() => input.props.onBlur())
  }
  return {
    renderer, state, source, press, playGraph, fill,
    select: (label: string, value: string) => act(() => renderer.root.findByProps({ 'aria-label': label }).props.onChange({ currentTarget: { value } })),
    openAdmission: (nodeId: string, pinId: string, message: string) => act(() => {
      documentRequest = { ...documentRequest!, focusNodeId: nodeId,
        admissionDiagnostic: { source: source(), nodeId, pinId, message } }
      renderer.update(render())
    }),
    remountDock: () => act(() => { dockRevision++; renderer.update(render()) }),
    undo: () => act(() => { history = stepGameHistory(history, 'undo'); renderer.update(render()) }),
    close: () => act(() => renderer.unmount()),
  }
}

it('creates a blank Actor graph in one undo and authors a real event wire with buttons', () => {
  const ui = mountBehavior()
  try {
    const before = ui.state().past.length
    ui.press('New Behavior')
    const empty = ui.playGraph()
    expect(empty).toMatchObject({ name: 'Actor Behavior', entries: {}, nodes: [] })
    expect(ui.state().past.length).toBe(before + 1)
    const level = ui.source().levels[0]
    expect(level.behaviors).toEqual([{ entityId: 'actor', graphId: empty.id }])
    expect(level.entities[0].components.map(component => component.type)).toEqual(['trigger2d'])

    ui.press('Add Show hint')
    const nodeId = ui.playGraph().nodes[0].id
    ui.fill(ui.renderer.root.findByProps({ 'aria-label': 'Text' }), 'Open the gate.')
    ui.remountDock()
    expect(ui.renderer.root.findByProps({ 'data-behavior-node-heading': nodeId }).props['aria-pressed']).toBe(true)
    const beforeWire = ui.state().past.length
    ui.press('Connect On Interact')
    ui.press('Connect to Show hint')
    expect(ui.state().past.length).toBe(beforeWire + 1)
    expect(ui.renderer.root.findByProps({ 'data-game-behavior-wire': nodeId })).toBeDefined()
    expect(compileGameBehaviorProgram(ui.playGraph())).toMatchObject({
      entries: { interact: 0 }, nodeIds: [nodeId], instructions: [{ type: 'hint', text: 'Open the gate.' }],
    })
    ui.press('Validate')
    expect(ui.renderer.root.findAllByProps({ role: 'status' }).map(result => result.children.join('')))
      .toContain('IR v1 · 1 instruction · 1 connected event')

    ui.press('Close Visual Code')
    ui.undo()
    expect(ui.playGraph().entries).toEqual({})
    expect(ui.playGraph().nodes[0]).toMatchObject({ id: nodeId, text: 'Open the gate.' })
  } finally { ui.close() }
})

it('finds Pause Game, upgrades the source in one undo and connects it to an Actor condition', () => {
  const ui = mountBehavior()
  try {
    ui.press('New Behavior')
    const legacy = ui.playGraph()
    const search = ui.renderer.root.findByProps({ 'aria-label': 'Search nodes' })
    act(() => search.props.onChange({ currentTarget: { value: 'Pause' } }))
    expect(ui.renderer.root.findByProps({ 'aria-label': 'Game Flow' }).findAllByType('button')
      .map(button => button.props['aria-label'])).toEqual(['Add Pause Game'])
    const beforeAdd = ui.state().past.length
    ui.press('Add Pause Game')
    expect(ui.playGraph()).toMatchObject({ version: 2, nodes: [{ type: 'pauseGame' }] })
    expect(ui.state().past.length).toBe(beforeAdd + 1)
    ui.undo()
    expect(ui.playGraph()).toEqual(legacy)

    ui.press('Add Pause Game')
    act(() => search.props.onChange({ currentTarget: { value: '' } }))
    ui.press('Add Branch')
    ui.press('Add Boolean constant')
    ui.press('Connect On Interact')
    ui.press('Connect to Branch')
    ui.press('Connect Boolean constant Result output')
    ui.press('Connect to Branch Condition input')
    ui.press('Connect Branch True')
    ui.press('Connect to Pause Game')
    ui.press('Validate')
    expect(ui.renderer.root.findAllByProps({ role: 'status' }).map(result => result.children.join('')))
      .toContain('IR v2 · 2 instructions · 1 connected event')
    expect(compileGameBehaviorProgram(ui.playGraph())).toMatchObject({
      version: 2, instructions: expect.arrayContaining([expect.objectContaining({ type: 'pauseGame' })]),
    })
  } finally { ui.close() }
})

it('rejects edits to other graph records or level state from the open Visual Code document', () => {
  const source: GameProjectSourceV1 = { ...project, behaviorGraphs: [
    { id: 'open', name: 'Open', version: 1, entries: {}, nodes: [] },
    { id: 'other', name: 'Other', version: 1, entries: {}, nodes: [] },
  ] }
  expect(() => gameBehaviorDocumentEdit(source, 'open', current => ({ ...current!, levels: [] }))).toThrow('only the open behavior graph')
  expect(() => gameBehaviorDocumentEdit(source, 'open', current => ({ ...current!, behaviorGraphs: current!.behaviorGraphs!
    .map(graph => graph.id === 'other' ? { ...graph, name: 'Other name' } : graph) }))).toThrow('only the open behavior graph')
  expect(gameBehaviorDocumentEdit(source, 'open', current => ({ ...current!, behaviorGraphs: current!.behaviorGraphs!
    .map(graph => graph.id === 'open' ? { ...graph, name: 'Changed' } : graph) })).behaviorGraphs?.[0].name).toBe('Changed')
})

it('reports an actionable node for a cycle or missing binding while keeping source unchanged', () => {
  const ui = mountBehavior()
  try {
    ui.press('New Behavior')
    ui.press('Add Show hint')
    const before = ui.state()
    ui.press('Connect Show hint Next')
    ui.press('Connect to Show hint')
    expect(ui.state()).toEqual(before)
    expect(ui.renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('cycle')
    ui.press('Focus Show hint')
    expect(ui.renderer.root.findByProps({ 'data-behavior-node-heading': ui.playGraph().nodes[0].id }).props['aria-pressed']).toBe(true)
    ui.press('Cancel Connection')

    ui.press('Add Request level')
    const withRequest = ui.state()
    ui.press('Validate')
    expect(ui.renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('missing exit for actor')
    expect(ui.state()).toEqual(withRequest)
    ui.press('Focus Request level')
    expect(ui.renderer.root.findByProps({ 'data-behavior-node-heading': ui.playGraph().nodes[1].id }).props['aria-pressed']).toBe(true)
  } finally { ui.close() }
})


it('authors typed cables from linked Player and assembly sources without publishing incompatible rewires', () => {
  const actor = { ...project.levels[0].entities[0], definitionId: 'door' }
  const hand = { ...newRectLayer(), id: 'hand-layer', name: 'Hand' }
  const playerComposition = emptyScene()
  const compositions = new Map([
    ['player-composition', { ...playerComposition, layers: [hand] }],
    ['unlinked-composition', emptyScene()],
  ])
  const player = { ...actor, id: 'player', name: 'Player', definitionId: undefined, components: [
    { id: 'player2d', type: 'player2d', speed: 120 } as const,
    { id: 'visual2d', type: 'visual2d', compositionId: 'player-composition' } as const,
  ] }
  const slotted = placeGameAssembly({
    ...project,
    levels: [{ ...project.levels[0], entities: [] }],
    definitions: [{
      id: 'door', name: 'Door', revision: 1, components: [], assembly: {
        version: 1, members: [
          { id: 'leaf', name: 'Leaf', transform: actor.transform, components: [] },
          { id: 'handle', name: 'Handle', transform: actor.transform, parentId: 'leaf', components: [] },
        ], hinge: { memberId: 'leaf', pivot: { x: 0, y: 0 }, angleDegrees: 90, initialPose: 'closed' },
      },
    }],
  }, 'level', actor, (() => { let memberId = 0; return () => `part-${++memberId}` })())
  const ui = mountBehavior({ ...slotted, levels: [{ ...slotted.levels[0], entities: [...slotted.levels[0].entities, player] }] },
    compositions)
  try {
    ui.press('New Behavior')
    expect(ui.playGraph().version).toBe(1)
    ui.press('Add Hand point')
    expect(ui.playGraph().version).toBe(2)
    const compositionField = ui.renderer.root.findByProps({ 'aria-label': 'Player composition' })
    expect(compositionField.findAllByType('option').map(option => option.props.value)).toEqual(['', 'player-composition'])
    ui.select('Player composition', 'player-composition')
    ui.select('Hand layer', 'hand-layer')
    ui.press('Add Grip point')
    ui.select('Grip member', 'handle')
    ui.press('Add Distance 2D')
    ui.press('Add Distance constant')
    ui.press('Add At most')
    ui.press('Add Branch')
    ui.press('Add Move hinge')
    ui.press('Connect While Overlapping')
    ui.press('Connect to Branch')
    ui.press('Validate')
    expect(ui.renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('condition')
    ui.press('Connect Branch True')
    ui.press('Connect to Move hinge')
    ui.press('Connect Hand point Point output')
    ui.press('Connect to Distance 2D From input')
    ui.press('Connect Grip point Point output')
    ui.press('Connect to Distance 2D To input')
    ui.press('Connect Distance 2D Distance output')
    ui.press('Connect to At most Value input')
    ui.press('Connect Distance constant Distance output')
    ui.press('Connect to At most Limit input')
    const beforeRejectedLink = ui.state()
    ui.press('Connect Hand point Point output')
    ui.press('Connect to At most Limit input')
    expect(ui.state()).toBe(beforeRejectedLink)
    expect(ui.renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('cannot feed distance')
    ui.press('Cancel Connection')

    ui.press('Connect At most Result output')
    ui.press('Connect to Branch Condition input')
    const graph = ui.playGraph()
    expect(graph.dataLinks).toHaveLength(5)
    expect(ui.renderer.root.findAll(item => item.type === 'path' && item.props['data-game-behavior-data-wire'])).toHaveLength(5)
    expect(graph.dataNodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'handPoint', compositionId: 'player-composition', layerId: 'hand-layer' }),
      expect.objectContaining({ type: 'gripPoint', memberId: 'handle' }),
    ]))
    expect(compileGameBehaviorProgram(graph)).toMatchObject({
      version: 2, dataNodes: expect.arrayContaining([expect.objectContaining({ type: 'handPoint' })]),
      instructions: expect.arrayContaining([expect.objectContaining({ type: 'moveHinge', mode: 'openOnce' })]),
    })
    ui.press('Validate')
    expect(ui.renderer.root.findAllByProps({ role: 'status' }).map(result => result.children.join('')))
      .toContain('IR v2 · 2 instructions · 1 connected event')
    const handId = graph.dataNodes!.find(node => node.type === 'handPoint')!.id
    ui.openAdmission(handId, 'layerId', 'The saved Hand layer is missing.')
    expect(ui.renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('The saved Hand layer is missing.')
    ui.press('Focus Hand point')
    expect(ui.renderer.root.findByProps({ 'data-behavior-node-heading': handId }).props['aria-pressed']).toBe(true)
    ui.press('Close Visual Code')
    ui.undo()
    expect(ui.playGraph().dataLinks).toHaveLength(4)
  } finally { ui.close() }
})


it('retains the exact graph, data node and pin when Play fails admission', () => {
  let preview!: ReturnType<typeof useGamePreview>
  const onActive = vi.fn()
  function PreviewHarness() {
    preview = useGamePreview(onActive)
    return null
  }
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<PreviewHarness />) })
  try {
    act(() => { preview.start('intro', () => {
      throw new GameBehaviorCompileError('door', 'The saved Hand layer is missing.', 'hand', 'layerId')
    }) })
    expect(preview.mode).toBe('stopped')
    expect(preview.error).toContain('The saved Hand layer is missing.')
    expect(preview.errorLocation).toMatchObject({ graphId: 'door', nodeId: 'hand', pinId: 'layerId', levelId: 'intro' })
    expect(onActive).toHaveBeenLastCalledWith(false)
  } finally { act(() => renderer.unmount()) }
})
