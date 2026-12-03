import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { acquireSceneText } from '../../export/text'
import type { GameProjectSourceV1 } from '../../game/types'
import { resolveLevelEntities, reparentGameEntity } from '../../game/project'
import { initHistory, pushHistory } from '../history'
import { activateProject2DScene } from './Project2DWorkspace'
import { decodeGameWorkspace, dispatchGameCommand, makeGameCommand, selectGameLevel, stepGameHistory } from './GameWorkspace'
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

it('preserves selected level, field overrides and opaque extension data in durable recovery', async () => {
  const withOverride = structuredClone(project)
  Object.assign(withOverride.levels[0].entities[1], { componentFieldOverrides: [{ field: 'visual2d.compositionId', value: 'alternate' }] })
  const edited = selectGameLevel(dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Game', () => withOverride)), 'level')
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
