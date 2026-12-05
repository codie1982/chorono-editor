import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { acquireSceneText } from '../../export/text'
import { resolveGameAnimationBinding } from '../../game/animation/animationBinding'
import { makeGameAnimationFixture } from '../../game/runtime/__tests__/gameAnimationFixture'
import { makeGameSpeedBlendFixture } from '../../game/runtime/__tests__/gameSpeedBlendFixture'
import type { ChronoScene } from '../../types'
import { initHistory, undoHistory } from '../history'
import { importedCompositionSource, publishExternal2DComposition, stageExternal2DComposition } from './External2DComposition'
import { dispatchGameCommand, makeGameCommand } from './GameWorkspace'
import { activateProject2DScene } from './Project2DWorkspace'
import { readSessionProject } from './SessionProject'

/** Use distinct embedded revisions for the same original asset ID and Game
 * contacts whose dimensions and priority differ from their defaults. */
function fixture() {
  const { project, scene, ids } = makeGameAnimationFixture()
  const asset = { id: 'paper', name: 'Paper', type: 'image' as const, url: 'data:image/png;base64,AA==' }
  const importScene: ChronoScene = { ...scene, assets: [asset],
    composition: { ...scene.composition, backgroundFill: { type: 'image', image: { version: 1, assetId: asset.id } } } }
  const level = project.levels[0]
  const [player, ...others] = level.entities
  const withTrigger = { ...player, components: [...player.components,
    { id: 'sense', type: 'trigger2d' as const, width: 19, height: 17, priority: 8 }] }
  const history = dispatchGameCommand(initHistory({ ...emptyScene(), assets: [{ ...asset, url: 'data:image/png;base64,Aw==' }] }),
    makeGameCommand('Create acceptance game', () => ({ ...project, levels: [{ ...level, entities: [withTrigger, ...others] }] })))
  const stage = (revision: ChronoScene) => stageExternal2DComposition(revision, ids.composition, new AbortController().signal)
  return { history, ids, importScene, stage }
}

it('adopts the active file source with isolated media, preserves Actor bindings and source history through reimport and reopen', async () => {
  const { history, ids, importScene, stage } = fixture()
  const added = publishExternal2DComposition(history, ids.composition, 'Motion.chorono.json', await stage(importScene), { folder: 'game/game-objects' })
  const previous = importedCompositionSource(added, ids.composition)!
  expect(added.present).toBe(history.present)
  expect(added.gameWorkspace?.present?.libraryFolders?.[`composition/${ids.composition}`]).toBe('game/game-objects')
  expect(previous.assets[0].id).not.toBe(history.present.assets[0].id)
  expect(previous.composition.backgroundFill?.image?.assetId).toBe(previous.assets[0].id)
  expect(previous.timelines).toEqual(importScene.timelines)
  expect(previous.stateMachines).toEqual(importScene.stateMachines)

  const revision = await stage({ ...importScene,
    assets: [{ ...importScene.assets[0], url: 'data:image/png;base64,AQ==' }],
    timelines: importScene.timelines.map(timeline => ({ ...timeline, durationMs: timeline.durationMs + 10 })),
  })
  const updated = publishExternal2DComposition(added, ids.composition, 'Motion v2.chorono.json', revision, { previous })
  expect(updated.gameWorkspace).toBe(added.gameWorkspace)
  expect(updated.present).toBe(added.present)
  const next = importedCompositionSource(updated, ids.composition)!
  expect(next.assets[0]).toMatchObject({ id: previous.assets[0].id, url: 'data:image/png;base64,AQ==' })
  expect(next.timelines.map(timeline => timeline.durationMs)).toEqual([130, 160])
  expect(resolveGameAnimationBinding(next, { stateMachineId: ids.machine, speedParameterId: ids.speed }).machine.id).toBe(ids.machine)
  expect(() => publishExternal2DComposition(updated, ids.composition, 'Stale.json', revision, { previous })).toThrow(/changed/)
  const output = await acquireSceneText(updated.present, 'editor-json', { session: { sessionId: 'composition-import', history: updated } })
  try {
    const reopened = readSessionProject(JSON.parse(output.value.text)).history
    expect(reopened.gameWorkspace?.present?.levels).toEqual(added.gameWorkspace?.present?.levels)
    const active = activateProject2DScene(reopened, ids.composition)
    expect(importedCompositionSource(active, ids.composition)).toBe(active.present)
    expect(active.workspace2D?.scenes.find(entry => entry.id === ids.composition)?.externalFileName).toBe('Motion v2.chorono.json')
    expect(undoHistory(active).present.timelines.map(timeline => timeline.durationMs)).toEqual([120, 150])
    const nextActive = publishExternal2DComposition(active, ids.composition, 'Motion v3.chorono.json', revision, { previous: active.present })
    expect(nextActive.present.assets.map(asset => asset.id)).toEqual(expect.arrayContaining(['paper', previous.assets[0].id]))
    expect(nextActive.gameWorkspace).toBe(active.gameWorkspace)
  } finally { output.release() }
})

it('rejects a revision that removes a used Timeline, machine or controller input, without adopting it', async () => {
  const { history, ids, importScene, stage } = fixture()
  const added = publishExternal2DComposition(history, ids.composition, 'Motion.json', await stage(importScene), { folder: 'game/game-objects' })
  const previous = importedCompositionSource(added, ids.composition)!
  const missingMachine = await stage({ ...importScene, stateMachines: importScene.stateMachines?.filter(machine => machine.id !== ids.machine) })
  expect(() => publishExternal2DComposition(added, ids.composition, 'Revised.json', missingMachine, { previous })).toThrow(/missing State Machine "locomotion"/)
  const missingClip = await stage({ ...importScene, stateMachines: [], timelines: importScene.timelines.slice(1) })
  expect(() => publishExternal2DComposition(added, ids.composition, 'Revised.json', missingClip, { previous })).toThrow(/missing Timeline "idle-clip"/)
  const incompatible = await stage({ ...importScene, parameters: [{ ...importScene.parameters[0], type: 'boolean', defaultValue: false }],
    stateMachines: importScene.stateMachines?.map(machine => ({ ...machine, transitions: [] })) })
  expect(() => publishExternal2DComposition(added, ids.composition, 'Revised.json', incompatible, { previous })).toThrow(/Player.*numeric Speed/)
  await expect(stage({ ...importScene, assets: [] })).rejects.toThrow(/paper.*missing/)
  await expect(stage({ ...importScene, assets: [{ ...importScene.assets[0], url: 'blob:unavailable' }] })).rejects.toThrow(/embedded media/)
  expect(importedCompositionSource(added, ids.composition)).toBe(previous)
  expect(added.gameWorkspace?.present?.levels).toEqual(history.gameWorkspace?.present?.levels)
})

it('retains a bound Speed Blend on reimport while accepting revised gait durations', async () => {
  const { history, ids, stage } = fixture()
  const { scene, machine, unblended, walkId, axis } = makeGameSpeedBlendFixture()
  const added = publishExternal2DComposition(history, ids.composition, 'Locomotion.json', await stage(scene), { folder: 'game/game-objects' })
  const previous = importedCompositionSource(added, ids.composition)!
  const missingAxis = await stage({ ...scene, stateMachines: [scene.stateMachines[0], unblended] })
  expect(() => publishExternal2DComposition(added, ids.composition, 'Locomotion.json', missingAxis, { previous }))
    .toThrow(/missing the Speed Blend/)
  const clipUpdated = await stage({ ...scene, timelines: scene.timelines.map(clip => clip.id !== walkId
    ? clip : { ...clip, durationMs: 1400 }) })
  const updated = publishExternal2DComposition(added, ids.composition, 'Locomotion.json', clipUpdated, { previous })
  const source = importedCompositionSource(updated, ids.composition)!
  expect(source.stateMachines?.find(item => item.id === machine.id)?.states[0].speedBlend).toEqual(axis)
  expect(source.timelines.find(clip => clip.id === walkId)?.durationMs).toBe(1400)
  expect(updated.gameWorkspace).toBe(added.gameWorkspace)
})

it('keeps an exact Game Timeline Event binding across retiming and rejects removal', async () => {
  const { history, ids, importScene, stage } = fixture()
  const event = { id: 'landed', name: 'Landed', timeMs: 40 }
  const clipId = importScene.timelines[0].id
  const route = { compositionId: ids.composition, timelineId: clipId, eventId: event.id, nodeId: 'hint' }
  const withGraph = dispatchGameCommand(history, makeGameCommand('Bind Timeline Event', current => ({
    ...current!, behaviorGraphs: [{ id: 'motion', name: 'Motion', version: 2, entries: {}, dataNodes: [], dataLinks: [],
      nodes: [{ id: 'hint', type: 'hint', text: 'Landed' }], animationEvents: [route] }],
    levels: current!.levels.map(level => ({ ...level, behaviors: [{ entityId: level.entities[0].id, graphId: 'motion' }] })),
  })))
  const marked = { ...importScene, timelines: importScene.timelines.map(clip => clip.id === clipId ? { ...clip, events: [event] } : clip) }
  const added = publishExternal2DComposition(withGraph, ids.composition, 'Motion.json', await stage(marked), { folder: 'game/game-objects' })
  const previous = importedCompositionSource(added, ids.composition)!
  const removed = await stage(importScene)
  expect(() => publishExternal2DComposition(added, ids.composition, 'Broken.json', removed, { previous })).toThrow(/Player.*Animation Events.*landed/)
  const retimed = await stage({ ...marked, timelines: marked.timelines.map(clip => clip.id === clipId
    ? { ...clip, events: [{ ...event, name: 'Footstep', timeMs: 65 }] } : clip) })
  const updated = publishExternal2DComposition(added, ids.composition, 'Motion v2.json', retimed, { previous })
  expect(updated.gameWorkspace?.present?.behaviorGraphs?.[0].animationEvents).toEqual([route])
  expect(importedCompositionSource(updated, ids.composition)!.timelines[0].events).toEqual([{ ...event, name: 'Footstep', timeMs: 65 }])
})
