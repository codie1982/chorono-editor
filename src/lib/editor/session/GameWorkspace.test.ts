import { expect, it } from 'vitest'
import { emptyScene, newTimeline } from '../../defaults'
import { acquireSceneText } from '../../export/text'
import { resolveGameAnimationBinding } from '../../game/animation/animationBinding'
import { setGameActorAnimationBinding } from '../../game/componentAuthoring'
import type { GameProjectSourceV1 } from '../../game/types'
import { resolveLevelEntities, reparentGameEntity } from '../../game/project'
import { DEFAULT_GAME_SETTINGS, gameEditorStartupLevel } from '../../game/setup/gameSettings'
import type { ChronoScene, StateMachineDefinition } from '../../types'
import { initHistory, pushHistory, redoHistory, undoHistory } from '../history'
import { activateProject2DScene } from './Project2DWorkspace'
import { decodeGameWorkspace, dispatchGameAnimationCommand, dispatchGameCommand, gameEditorStartupPreference, makeGameCommand,
  selectGameLevel, stepGameHistory } from './GameWorkspace'
import { makeSessionProject, readSessionProject } from './SessionProject'
import { decodeCheckpoint, writeSessionJournal, type SessionCheckpoint } from '../persistence/recovery/SessionCheckpoint'
import { restoreSessionCheckpoint, saveSessionCheckpoint } from '../persistence/recovery/SessionCheckpointIO'
import type { SessionCheckpointStore } from '../persistence/recovery/IndexedDbSessionStore'

const project: GameProjectSourceV1 = {
  version: 1,
  games: [{ id: 'game', name: 'Test', levelIds: ['level'], entryLevelId: 'level' }],
  levels: [{ id: 'level', name: 'Courtyard', width: 800, height: 480, spawns: [], exits: [],
    entities: [
      { id: 'parent', name: 'Group', transform: { x: 30, y: 50, rotation: 90, scaleX: 2, scaleY: 2 }, components: [] },
      { id: 'child', name: 'Visual', parentId: 'parent', definitionId: 'def',
        transform: { x: 10, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, components: [] },
    ] }],
  definitions: [{ id: 'def', name: 'Visual source', revision: 1, components: [
    { id: 'visual', type: 'visual2d', compositionId: 'main' },
    { id: 'extension', type: 'unknown', typeId: 'future-effect', payload: { data: [1, 'x'] } },
  ] }],
}

const motionBinding = { stateMachineId: 'movement', speedParameterId: 'speed' }
const movement: StateMachineDefinition = {
  id: motionBinding.stateMachineId, name: 'Movement', initialStateId: 'idle',
  states: [{ id: 'idle', name: 'Idle', timelineId: 'idle-clip' }, { id: 'run', name: 'Run', timelineId: 'run-clip' }],
  transitions: [{ id: 'go', from: 'idle', to: 'run', guard: { param: 'speed', op: '>=', value: 10 }, blendMs: 120 }],
}

/** Shared source changes and binding creation are issued together, as from Game Inspector. */
function createMovement(history: ReturnType<typeof initHistory>) {
  let ready = false
  const command = makeGameCommand('Bind', source => {
    expect(ready).toBe(true)
    return setGameActorAnimationBinding(source!, 'level', 'child', motionBinding, () => 'animator')
  })
  return dispatchGameAnimationCommand(history, 'main', scene => {
    ready = true
    return { ...scene, stateMachines: [...(scene.stateMachines ?? []), movement],
      timelines: [...scene.timelines, ...movement.states.map(state => ({ ...newTimeline(), id: state.timelineId }))],
      parameters: [...scene.parameters, { id: 'speed', name: 'Speed', type: 'number', defaultValue: 0 }] }
  }, command)
}

/** Change only the source-owned transition duration, leaving Game source identity intact. */
function blendDuration(scene: ChronoScene, blendMs: number): ChronoScene {
  return { ...scene, stateMachines: scene.stateMachines!.map(machine => machine.id === movement.id
    ? { ...machine, transitions: [{ ...machine.transitions[0], blendMs }] } : machine) }
}

it('creates and binds the shared controller in one durable step while its 2D source is inactive', () => {
  const initial = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Game', () => project))
  const named = pushHistory(initial, { ...initial.present, composition: { ...initial.present.composition, id: 'Actor Artwork' } })
  const otherScene = activateProject2DScene(named, 'other', { name: 'Other Scene' })
  const created = createMovement(otherScene)
  expect(created.present).toBe(otherScene.present)
  expect(created.gameWorkspace!.present!.levels[0].entities[1].components).toContainEqual({
    id: 'animator', type: 'animationController2d', ...motionBinding,
  })

  const roundTrip = (history: typeof created) => readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(history, 'animation')))).history
  const undone = stepGameHistory(roundTrip(created), 'undo')
  expect(undone.gameWorkspace!.present).toEqual(project)
  expect(activateProject2DScene(undone, 'main').present).toEqual(named.present)

  const reopened = stepGameHistory(roundTrip(undone), 'redo')
  const artwork = activateProject2DScene(reopened, 'main')
  expect(artwork.present.stateMachines).toContainEqual(movement)
  expect(artwork.present.timelines.map(timeline => timeline.id)).toEqual([...named.present.timelines.map(timeline => timeline.id), 'idle-clip', 'run-clip'])
  expect(artwork.present.parameters).toContainEqual({ id: 'speed', name: 'Speed', type: 'number', defaultValue: 0 })
  const ordinaryUndo = undoHistory(artwork)
  expect(ordinaryUndo.present.composition.id).toBe(initial.present.composition.id)
  expect(ordinaryUndo.present.stateMachines).toContainEqual(movement)
  expect(redoHistory(ordinaryUndo).present.composition.id).toBe('Actor Artwork')
  expect(ordinaryUndo.gameWorkspace!.present!.levels[0].entities[1].components).toEqual(created.gameWorkspace!.present!.levels[0].entities[1].components)
})

it('undoes a source-only Game animation edit without rewinding independent 2D records', () => {
  const initial = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Game', () => project))
  const created = createMovement(initial)
  const changed = dispatchGameAnimationCommand(created, 'main', scene => blendDuration(scene, 240))
  expect(changed.gameWorkspace!.present).toBe(created.gameWorkspace!.present)
  const other = { ...movement, id: 'other', name: 'Other Machine' }
  const withOther = pushHistory(changed, { ...changed.present, stateMachines: [...changed.present.stateMachines!, other] })
  const undone = stepGameHistory(withOther, 'undo')
  expect(undone.present.stateMachines).toEqual([movement, other])
  expect(undoHistory(undone).present.stateMachines).toEqual([movement])
  expect(stepGameHistory(undone, 'redo').present.stateMachines![0].transitions[0].blendMs).toBe(240)
  const conflict = pushHistory(changed, blendDuration(changed.present, 300))
  expect(() => stepGameHistory(conflict, 'undo')).toThrow('changed in the linked 2D composition')
  expect(conflict.present.stateMachines![0].transitions[0].blendMs).toBe(300)

  const timelineConflict = pushHistory(created, { ...created.present, stateMachines: [movement, other] })
  expect(() => stepGameHistory(timelineConflict, 'undo')).toThrow('Timeline is used by state machine "Other Machine"')
  expect(timelineConflict.gameWorkspace!.present).toBe(created.gameWorkspace!.present)

  const restoredOther = redoHistory(stepGameHistory(undoHistory(timelineConflict), 'undo'))
  expect(restoredOther.present).toEqual(timelineConflict.present)
  expect(resolveGameAnimationBinding(restoredOther.present, motionBinding).machine).toEqual(movement)
})

it('preserves a 2D revision without borrowed clips and reports the missing Game source', () => {
  const initial = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Game', () => project))
  const borrowed = pushHistory(initial, { ...initial.present,
    timelines: [...initial.present.timelines, ...movement.states.map(state => ({ ...newTimeline(), id: state.timelineId }))],
    parameters: [{ id: 'speed', name: 'Speed', type: 'number', defaultValue: 0 }],
  })
  const binding = makeGameCommand('Bind', source => setGameActorAnimationBinding(source!, 'level', 'child', motionBinding, () => 'animator'))
  const created = dispatchGameAnimationCommand(borrowed, 'main', scene => ({ ...scene, stateMachines: [movement] }), binding)
  expect(resolveGameAnimationBinding(created.present, motionBinding).machine).toEqual(movement)

  const preceding = undoHistory(created)
  expect(preceding.present).toBe(initial.present)
  expect(() => resolveGameAnimationBinding(preceding.present, motionBinding)).toThrow('must exist once in the linked composition')
  expect(resolveGameAnimationBinding(redoHistory(preceding).present, motionBinding).machine).toEqual(movement)

  const beforeClips = undoHistory(stepGameHistory(created, 'undo'))
  expect(() => stepGameHistory(beforeClips, 'redo')).toThrow('still needs 2D timeline idle-clip')
  expect(beforeClips.gameWorkspace!.present).toBe(project)
})

it('keeps cross-source Game history aligned when redo is invalidated or old steps expire', () => {
  const initial = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Game', () => project))
  const created = createMovement(initial)
  const rename = (index: number) => makeGameCommand('Rename Game', source => ({ ...source!, games: [{ ...source!.games[0], name: `Game ${index}` }] }))
  const redone = stepGameHistory(dispatchGameCommand(created, rename(0)), 'undo')
  const branched = dispatchGameAnimationCommand(redone, 'main', scene => blendDuration(scene, 180))
  expect(branched.gameWorkspace?.future).toEqual([])
  expect(branched.gameWorkspace?.animationFuture).toBeUndefined()
  expect(() => decodeGameWorkspace({ ...branched.gameWorkspace, animationPast: [{ compositionId: 'main' }] })).toThrow('Invalid Game workspace history')
  let retained = branched
  for (let i = 0; i < 50; i++) retained = dispatchGameCommand(retained, rename(i))
  expect(retained.gameWorkspace?.past).toHaveLength(50)
  expect(retained.gameWorkspace?.animationPast).toBeUndefined()
  expect(retained.present.stateMachines![0].transitions[0].blendMs).toBe(180)
})

it('keeps independent Game and 2D histories through switching, portable save and reopening', async () => {
  const blank = initHistory(emptyScene())
  expect(makeSessionProject(blank, 'session').editorSession.version).toBe(1)
  const added = selectGameLevel(dispatchGameCommand(blank, makeGameCommand('Create Game', () => project)), 'level')
  const switched = activateProject2DScene(added, 'second', { name: 'Second' })
  const renamed = { ...switched.present, composition: { ...switched.present.composition, id: 'Renamed' } }
  const edited = pushHistory(switched, renamed)
  const undone = stepGameHistory(edited, 'undo')
  expect(undone.gameWorkspace?.present).toBeNull()
  expect(undone.present).toBe(renamed)
  expect(undone.past).toBe(edited.past)
  const data = await acquireSceneText(undone.present, 'editor-json', { session: { sessionId: 'session', history: undone } })
  try {
    const saved = JSON.parse(data.value.text)
    expect(saved.editorSession.version).toBe(3)
    const opened = stepGameHistory(readSessionProject(saved).history, 'redo')
    const original = activateProject2DScene(opened, 'main')
    expect(original.gameWorkspace?.present).toEqual(project)
    expect(original.gameWorkspace?.activeLevelId).toBe('level')
    expect(original.past).toHaveLength(0)
  } finally { data.release() }
})

it('preserves Game data in the existing recovery journal and rejects unsupported history', async () => {
  const history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Game', () => project))
  const records = new Map<string, string>()
  const metadata = { version: 2 as const, id: 'journal', sequence: 1, savedAt: 12 }
  expect(writeSessionJournal({ setItem: (key, value) => { records.set(key, value) } }, metadata, history.present, history)).toBe(true)
  const record = decodeCheckpoint(JSON.parse(records.get('chorono.editor-recovery.v1.journal')!))!
  expect(record.version).toBe(3)
  const store: SessionCheckpointStore = {
    read: async () => undefined, latest: async () => null, hasAsset: async () => false,
    readAsset: async () => undefined, write: async () => {},
  }
  const restored = await restoreSessionCheckpoint(record, store)
  try { expect(restored.history.gameWorkspace?.present).toEqual(project) }
  finally { restored.release() }
  expect(() => decodeGameWorkspace({ present: { ...project, version: 2 }, past: [], future: [] })).toThrow('Unsupported Game source')
})

it('reopens the explicitly selected Game for a shared Level and leaves source Undo untouched', () => {
  const source = { ...project, games: [...project.games, { ...project.games[0], id: 'second', name: 'Second' }] }
  const initial = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create', () => source))
  const first = selectGameLevel(initial, 'level', 'game')
  const second = selectGameLevel(first, 'level', 'second')
  expect(second.gameWorkspace?.activeGameId).toBe('second')
  expect(second.gameWorkspace?.past).toBe(first.gameWorkspace?.past)
  expect(selectGameLevel(second, 'level')).toBe(second)
  expect(selectGameLevel(second, 'level', 'missing')).toBe(second)
  const loaded = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(second, 'shared-level')))).history
  expect(loaded.gameWorkspace?.activeGameId).toBe('second')
  expect(loaded.gameWorkspace?.activeLevelId).toBe('level')
  expect(() => decodeGameWorkspace({ ...second.gameWorkspace, activeGameId: {} })).toThrow('Game workspace')
})

it('migrates legacy editor startup outside every Game source snapshot when opening a saved project', () => {
  const bridge = { ...project.levels[0], id: 'bridge', name: 'Bridge' }
  const legacy = (editorStartupLevelId: string): GameProjectSourceV1 => ({
    ...project, levels: [...project.levels, bridge],
    games: [{ ...project.games[0], levelIds: ['level', 'bridge'], settings: { ...DEFAULT_GAME_SETTINGS, editorStartupLevelId } }],
  })
  const original = initHistory(emptyScene())
  original.gameWorkspace = { present: legacy('bridge'), past: [null, legacy('level')], future: [legacy('level')], activeLevelId: 'level' }
  const saved = makeSessionProject(original, 'legacy')
  const opened = readSessionProject(JSON.parse(JSON.stringify(saved))).history
  const workspace = opened.gameWorkspace!
  expect(workspace.activeLevelId).toBe('level')
  expect(workspace.editorStartupLevels).toEqual({ game: 'bridge' })
  for (const snapshot of [workspace.present, ...workspace.past, ...workspace.future]) {
    if (!snapshot) continue
    expect(snapshot.games[0].entryLevelId).toBe('level')
    expect(snapshot.games[0].settings).toEqual(DEFAULT_GAME_SETTINGS)
    expect(snapshot.definitions).toEqual(project.definitions)
  }
  const game = workspace.present!.games[0]
  expect(gameEditorStartupLevel(game, workspace.present!.levels, gameEditorStartupPreference(workspace.editorStartupLevels, game.id))).toBe('bridge')
  expect(original.gameWorkspace.present!.games[0].settings!.editorStartupLevelId).toBe('bridge')
  expect(readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(opened, 'legacy')))).history.gameWorkspace).toEqual(workspace)
})

it('updates workspace startup independently of Undo and rejects invalid combined changes atomically', () => {
  const bridge = { ...project.levels[0], id: 'bridge', name: 'Bridge' }
  const source: GameProjectSourceV1 = {
    ...project, levels: [...project.levels, bridge], games: [{ ...project.games[0], levelIds: ['level', 'bridge'] }],
  }
  const initial = selectGameLevel(dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create', () => source)), 'level')
  const edit = makeGameCommand('Settings', current => current!)
  const updated = dispatchGameCommand(initial, edit, { gameId: 'game', levelId: 'bridge' })
  expect(updated.gameWorkspace?.present).toBe(source)
  expect(updated.gameWorkspace?.past).toBe(initial.gameWorkspace?.past)
  expect(updated.gameWorkspace?.future).toBe(initial.gameWorkspace?.future)
  expect(updated.gameWorkspace?.activeLevelId).toBe('level')
  expect(updated.gameWorkspace?.editorStartupLevels).toEqual({ game: 'bridge' })
  const rename = makeGameCommand('Rename', current => ({ ...current!, games: [{ ...source.games[0], name: 'Renamed' }] }))
  expect(() => dispatchGameCommand(updated, rename, { gameId: 'game', levelId: 'missing' })).toThrow('editor startup level')
  expect(updated.gameWorkspace?.present?.games[0].name).toBe('Test')
  const cleared = dispatchGameCommand(updated, rename, { gameId: 'game' })
  const undone = stepGameHistory(cleared, 'undo')
  expect(undone.gameWorkspace?.present).toBe(source)
  expect(undone.gameWorkspace?.editorStartupLevels).toEqual({})
  expect(() => decodeGameWorkspace({ ...updated.gameWorkspace, editorStartupLevels: { game: [] } })).toThrow('Game workspace')
})

it('preserves selected level, field overrides and opaque extension data in durable recovery', async () => {
  const withOverride = structuredClone(project)
  Object.assign(withOverride.levels[0].entities[1], { componentFieldOverrides: [{ field: 'visual2d.compositionId', value: 'alternate' }] })
  const edited = selectGameLevel(dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Game', () => withOverride),
    { gameId: 'game', levelId: 'level' }), 'level')
  const history = activateProject2DScene(edited, 'alternate', { name: 'Alternate' })
  let latest: unknown
  const store: SessionCheckpointStore = {
    read: async () => latest, latest: async () => 'durable', hasAsset: async () => false, readAsset: async () => undefined,
    write: async (checkpoint: SessionCheckpoint) => { latest = structuredClone(checkpoint) },
  }
  await saveSessionCheckpoint(history.present, { version: 2, id: 'durable', sequence: 1, savedAt: 12 }, store, undefined, undefined, history)
  const checkpoint = decodeCheckpoint(await store.read('durable'))!
  expect(checkpoint.version).toBe(3)
  const restored = await restoreSessionCheckpoint(checkpoint, store)
  try {
    expect(restored.history.gameWorkspace).toEqual(history.gameWorkspace)
    expect(restored.history.workspace2D?.activeId).toBe('alternate')
    const source = restored.history.gameWorkspace!.present!
    const [visual, extension] = resolveLevelEntities(source, source.levels[0]).entities[1].components
    expect(visual).toMatchObject({ id: 'visual', compositionId: 'alternate' })
    expect(extension).toEqual({ id: 'extension', type: 'unknown', typeId: 'future-effect', payload: { data: [1, 'x'] } })
    expect(stepGameHistory(restored.history, 'undo').gameWorkspace?.present).toBeNull()
  } finally { restored.release() }
})

it('resolves shared components and preserves the world pose across Keep World reparent', () => {
  const level = project.levels[0]
  const world = resolveLevelEntities(project, level).entities[1]
  expect(world.transform.x).toBeCloseTo(30)
  expect(world.transform.y).toBeCloseTo(70)
  expect(world.components).toEqual(project.definitions[0].components)
  const moved = reparentGameEntity(level, 'child')
  expect(resolveLevelEntities(project, moved).entities[1].transform).toEqual(world.transform)
  expect(() => reparentGameEntity(level, 'parent', 'child')).toThrow('Invalid parent chain')
})
