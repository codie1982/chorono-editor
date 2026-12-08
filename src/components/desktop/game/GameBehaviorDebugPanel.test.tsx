import { useState } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { compileGameBehaviorProgram, type GameBehaviorGraph } from '@/lib/game/behavior'
import { GameBehaviorDebugger, gameBehaviorProgramRevision } from '@/lib/game/behavior/debugger'
import type { GameFrame } from '@/lib/game/runtime'
import type { GameProjectSourceV1, Level } from '@/lib/game/types'
import { GameBehaviorDebugPanel, GameBehaviorDebugToolbar, type GameBehaviorDebugPane } from './GameBehaviorDebugPanel'
import { GameBehaviorDebugBridge } from './gameBehaviorDebugBridge'

const graph: GameBehaviorGraph = {
  id: 'graph', name: 'Gate', version: 1, entries: { interact: 'hint' },
  nodes: [{ id: 'hint', type: 'hint', text: 'Open now.' }],
}
const program = compileGameBehaviorProgram(graph)
const xform = { x: 12.3456, y: 6, rotation: 15, scaleX: 1, scaleY: 1 }
const level: Level = {
  id: 'yard', name: 'Yard', width: 960, height: 540, spawns: [], exits: [],
  entities: ['near', 'far'].map(id => ({ id, name: `${id} gate`, transform: xform, components: [] })),
  behaviors: ['near', 'far'].map(entityId => ({ entityId, graphId: graph.id })),
}
const otherLevel: Level = { ...level, id: 'other', name: 'Other yard', entities: [level.entities[1], level.entities[0]] }
const source: GameProjectSourceV1 = {
  version: 1, games: [{ id: 'game', name: 'Game', levelIds: [level.id, otherLevel.id], entryLevelId: level.id }],
  levels: [level, otherLevel], definitions: [],
  behaviorGraphs: [graph],
}
const frame: GameFrame = {
  tick: 4, width: 960, height: 540, profile: '2d', droppedMs: 0, alpha: 1, events: [], behaviorEvents: [], previousActors: [],
  actors: level.entities.map(({ id, name }) => ({ id, name, ...xform, isPlayer: false, doorAngleDegrees: id === 'near' ? 47.5 : undefined,
    hingeAngleDegrees: id === 'near' ? 22.5 : undefined })),
}

/** Drive the UI with the real session bridge and debugger ring, using test
 * host spies only for the transport and candidate admission commands. */
function mountDebug(pause = false) {
  const bridge = new GameBehaviorDebugBridge()
  const runtime = new GameBehaviorDebugger()
  const onFocusNode = vi.fn()
  const behavior = pause ? { ...graph, version: 2 as const, entries: { interact: 'pause' },
    nodes: [{ id: 'pause', type: 'pauseGame' as const }], dataNodes: [], dataLinks: [] } : graph
  const revision = gameBehaviorProgramRevision(pause ? compileGameBehaviorProgram(behavior) : program)
  const transport = vi.fn()
  const reload = vi.fn(() => ({ graphId: graph.id, tick: frame.tick, revision }))
  const release = bridge.connect({ transport, revision: () => revision, reload })
  const shared = { bridge, graph: behavior, source: { ...source, behaviorGraphs: [behavior] },
    titles: pause ? new Map([['pause', 'Pause Game']]) : new Map([['hint', 'Show hint']]), onFocusNode }
  function Harness() {
    const [pane, onPane] = useState<GameBehaviorDebugPane>('Diagnostics')
    return <>
      <GameBehaviorDebugToolbar {...shared} />
      <GameBehaviorDebugPanel {...shared} level={level} actorId="near" nodeId="hint" pane={pane} onPane={onPane}>Compile diagnostics</GameBehaviorDebugPanel>
    </>
  }
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<Harness />) })
  const named = (type: 'button' | 'select', name: string) => renderer.root.findAllByType(type)
    .find(item => (item.props['aria-label'] ?? item.children.join('')) === name)!
  const press = (name: string) => act(() => named('button', name).props.onClick())
  const select = (name: string, value: string) => act(() => named('select', name).props.onChange({ currentTarget: { value } }))
  return { bridge, runtime, press, select, named, renderer, transport, reload, onFocusNode,
    close: () => { release(); act(() => renderer.unmount()) } }
}

it('shows one focusable Game Flow request for repeated presentations of a committed Pause tick', () => {
  const ui = mountDebug(true)
  try {
    act(() => ui.bridge.attach(ui.runtime, level.id, frame, 'playing'))
    ui.press('Trace')
    ui.press('Capture Trace')
    const tick = 5
    const committed: GameFrame = { ...frame, tick, behaviorEvents: [
      { kind: 'flowRequest', action: 'pause', tick, entityId: 'near', graphId: 'graph', nodeId: 'pause' },
    ] }
    act(() => {
      ui.bridge.publish(committed, 'playing')
      ui.bridge.publish(committed, 'paused')
      ui.bridge.publish({ ...committed, behaviorEvents: [] }, 'paused')
    })
    const row = ui.renderer.root.findByProps({ 'data-game-flow-request': 'pause' })
    expect(content(row)).toBe('Tick 5 Pause Game near gate · Game Flow Pause requested')
    ui.press('Focus Pause Game request at tick 5')
    expect(ui.onFocusNode).toHaveBeenCalledWith('pause')
    act(() => ui.bridge.attach(new GameBehaviorDebugger(), otherLevel.id, frame, 'playing'))
    expect(ui.renderer.root.findAllByProps({ 'data-game-flow-request': 'pause' })).toHaveLength(0)
  } finally { ui.close() }
})

/** Flatten only rendered text to assert formatting without depending on markup. */
function content(element: ReactTestInstance): string {
  return element.children.map(child => typeof child === 'string' ? child : content(child)).join(' ').replace(/\s+/g, ' ').trim()
}

it('sets an Actor breakpoint in the authoring Level and can remove it without touching graph source', () => {
  const ui = mountDebug()
  try {
    ui.press('Breakpoints')
    expect(ui.named('select', 'Breakpoint target').props.value).toBe('near')
    ui.press('Add Breakpoint')
    expect(ui.bridge.getSnapshot().breakpoints).toEqual([{ graphId: 'graph', nodeId: 'hint', levelId: 'yard', entityId: 'near' }])
    expect(ui.named('button', 'Add Breakpoint').props.disabled).toBe(true)
    ui.press('Show hint')
    expect(ui.onFocusNode).toHaveBeenCalledWith('hint')
    ui.press('Remove breakpoint for Show hint · near gate')
    ui.select('Breakpoint target', '')
    ui.press('Add Breakpoint')
    expect(ui.bridge.getSnapshot().breakpoints).toEqual([{ graphId: 'graph', nodeId: 'hint' }])
  } finally { ui.close() }
})

it('does not reuse an originating Actor ID in another Level or prefer an unrelated graph hit', () => {
  const ui = mountDebug()
  try {
    const moved: GameFrame = { ...frame, actors: [frame.actors[1], frame.actors[0]], breakpoint: {
      tick: frame.tick, graphId: 'other-graph', nodeId: 'other-node', entityId: 'near', pc: 0, invocation: 0,
      entry: 'interact', phase: 'behavior', outcome: 'committed', revision: 'other-revision',
    } }
    act(() => ui.bridge.attach(ui.runtime, otherLevel.id, moved, 'paused'))
    ui.press('Breakpoints')
    expect(ui.named('select', 'Breakpoint target').props.value).toBe('')
    ui.press('Watch')
    expect(ui.named('select', 'Watch Actor').props.value).toBe('far')
  } finally { ui.close() }
})

it('inspects the committed Actor and focuses bounded trace rows with their tick and PC', () => {
  const ui = mountDebug()
  try {
    ui.press('Watch')
    expect(content(ui.renderer.root)).toContain('Start Play to inspect committed Actor values.')
    act(() => ui.bridge.attach(ui.runtime, level.id, frame, 'paused'))
    expect(content(ui.renderer.root.findByType('table'))).toContain('World X 12.346 Number design units')
    expect(content(ui.renderer.root.findByType('table'))).toContain('Door angle 47.5 Number °')
    expect(content(ui.renderer.root.findByType('table'))).toContain('Hinge angle 22.5 Number °')
    ui.select('Watch Actor', 'far')
    expect(content(ui.renderer.root.findByType('table'))).not.toContain('Door angle')

    ui.press('Trace')
    ui.press('Capture Trace')
    expect(ui.named('button', 'Capture Trace').props['aria-pressed']).toBe(true)
    act(() => {
      for (let tick = 5; tick <= 262; tick++) ui.runtime.record(program, { tick, entityId: 'near', entry: 'interact', invocation: 0 }, [0])
      ui.bridge.publish({ ...frame, tick: 262 }, 'paused')
    })
    expect(content(ui.renderer.root)).toContain('Dropped in this world · 2')
    expect(content(ui.renderer.root)).toContain('near gate · On Interact · behavior · PC 0')
    expect(ui.renderer.root.findAllByType('li')).toHaveLength(256)
    ui.press('Focus Show hint at tick 262')
    expect(ui.onFocusNode).toHaveBeenCalledWith('hint')
  } finally { ui.close() }
})

it('allows Step and Reload at a paused tick through the real bridge', () => {
  const ui = mountDebug()
  try {
    act(() => ui.bridge.attach(ui.runtime, level.id, frame, 'playing'))
    expect(ui.named('button', 'Step').props.disabled).toBe(true)
    expect(ui.named('button', 'Reload').props.disabled).toBe(true)
    ui.press('Pause')
    act(() => ui.bridge.publish(frame, 'paused'))
    ui.press('Step')
    ui.press('Reload')
    expect(ui.transport.mock.calls).toEqual([['pause'], ['step']])
    expect(ui.reload).toHaveBeenCalledWith(graph)
    expect(content(ui.renderer.root)).toContain('Reloaded at tick 4')
    act(() => ui.bridge.publish(frame, 'paused', { menuOpen: true }))
    expect(content(ui.renderer.root)).toContain('Game paused · Pause screen open')
    expect(ui.named('button', 'Step').props.disabled).toBe(true)
    expect(ui.named('button', 'Resume').props.disabled).toBe(false)
    ui.press('Resume')
    ui.press('Stop')
    expect(ui.transport.mock.calls.slice(2)).toEqual([['resume'], ['stop']])
  } finally { ui.close() }
})


it('exposes captured points, distances and false conditions with their units in Trace', () => {
  const ui = mountDebug()
  try {
    const typed = compileGameBehaviorProgram({ ...graph, version: 2, dataLinks: [], dataNodes: [
      { id: 'hand', type: 'handPoint', compositionId: 'player', layerId: 'hand', x: 0, y: 0 },
      { id: 'threshold', type: 'distanceConstant', value: 12.3456 },
      { id: 'condition', type: 'booleanConstant', value: false },
    ] })
    act(() => ui.bridge.attach(ui.runtime, level.id, frame, 'paused'))
    ui.press('Trace')
    ui.press('Capture Trace')
    act(() => {
      ui.runtime.record(typed, { tick: 5, entityId: 'near', entry: 'interact', invocation: 0 }, [0,
        { nodeId: 'hand', value: { x: 0, y: -2.25 } },
        { nodeId: 'threshold', value: 12.3456 },
        { nodeId: 'condition', value: false },
      ])
      ui.bridge.publish({ ...frame, tick: 5 }, 'paused')
    })
    expect(content(ui.renderer.root.findByProps({ 'data-game-behavior-sample': 'point2d' }))).toContain('Sampled point ( 0 , -2.25 ) du')
    expect(content(ui.renderer.root.findByProps({ 'data-game-behavior-sample': 'distance' }))).toContain('Sampled distance 12.346 du')
    expect(content(ui.renderer.root.findByProps({ 'data-game-behavior-sample': 'boolean' }))).toContain('Sampled Boolean False')
  } finally { ui.close() }
})
