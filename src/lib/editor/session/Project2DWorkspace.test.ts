import { expect, it } from 'vitest'
import { assetSourcePool } from '../../asset/sources'
import { emptyScene, newRectLayer, newTimeline } from '../../defaults'
import { acquireSceneText } from '../../export/text'
import type { ChronoScene } from '../../types'
import { initHistory, pushHistory, redoHistory, undoHistory } from '../history'
import { activateProject2DScene, duplicateProject2DScene, project2DPlayhead, project2DSceneList, removeProject2DScene,
  rememberProject2DPlayhead, renameInactiveProject2DScene, restoreProject2DScene } from './Project2DWorkspace'
import { makeSessionProject, readSessionProject } from './SessionProject'

/** A and B deliberately reuse timelines and layer IDs to exercise scope. */
function frame(name: string, time: number, scene = emptyScene()): ChronoScene {
  const layer = { ...newRectLayer(), id: 'rect', name }
  const timeline = { ...newTimeline(), id: 'timeline', durationMs: time,
    tracks: [{ id: 'track', target: 'layers.rect.opacity', keyframes: [{ id: 'key', timeMs: time - 10, value: 0.5, easing: { type: 'linear' as const } }] }] }
  return { ...scene, layers: [layer], timelines: [timeline] }
}

it('duplicates the current source independently and removes/restores the active slot with its original history', () => {
  const source = frame('Original', 1200)
  const starting = initHistory({ ...source, composition: { ...source.composition, id: 'Opening' } })
  const edited = pushHistory(starting, { ...starting.present, layers: [{ ...source.layers[0], name: 'Edited' }] })
  const duplicated = { ...edited, workspace2D: duplicateProject2DScene(edited, 'main', 'copy') }
  const copy = duplicated.workspace2D.scenes[1].history!
  expect(copy.present.composition.id).toBe('Opening Copy')
  expect(copy.present.layers).toEqual(edited.present.layers)
  expect(copy.present.layers[0]).not.toBe(edited.present.layers[0])
  expect(copy.present.assets).toBe(edited.present.assets)
  expect(copy.past).toHaveLength(0)

  const { history, removed } = removeProject2DScene(duplicated, 'main', { timeMs: 50, timelineId: 'timeline' })
  expect(project2DSceneList(history).map(scene => scene.id)).toEqual(['copy'])
  expect(removed.entry.history.past).toBe(edited.past)
  expect(removed.entry.playhead?.timeMs).toBe(50)
  expect(() => removeProject2DScene(history, 'copy', { timeMs: 0 })).toThrow(/at least one/)
  const restored = { ...history, workspace2D: restoreProject2DScene(history, removed) }
  expect(project2DSceneList(restored).map(scene => scene.id)).toEqual(['main', 'copy'])
  expect(restored.present).toBe(history.present)
  expect(activateProject2DScene(restored, 'main').present.layers[0].name).toBe('Edited')
})

it('isolates timelines and both Undo/Redo stacks across switching and portable reopen', async () => {
  const empty = emptyScene(), intro = { ...empty, composition: { ...empty.composition, id: 'Intro' } }
  let current = undoHistory(pushHistory(pushHistory(initHistory(intro), frame('A1', 1000, intro)), frame('A2', 1100, intro)))
  expect(() => activateProject2DScene(current, 'duplicate', { name: ' intro ' })).toThrow(/already uses/)
  current = activateProject2DScene(current, 'ending', { name: 'Ending', playhead: { timeMs: 875.5, timelineId: 'timeline' } })
  expect(project2DPlayhead(current).timeMs).toBe(0)
  expect(current.present.layers).toHaveLength(0)
  expect(current.present.timelines).toHaveLength(1)
  expect(current.past).toHaveLength(0)
  current = pushHistory(current, frame('B1', 2100, current.present))
  current = pushHistory(current, frame('B2', 2400, current.present))
  const beforeBookmark = current
  current = rememberProject2DPlayhead(current, { timeMs: 275, timelineId: 'timeline' })
  expect(current.past).toBe(beforeBookmark.past)
  expect(current.present).toBe(beforeBookmark.present)
  expect(current.future).toBe(beforeBookmark.future)
  current = renameInactiveProject2DScene(current, 'main', 'Opening')
  const { width, height } = intro.composition
  expect(project2DSceneList(current)).toEqual([
    { id: 'main', name: 'Opening', active: false, size: { width, height } },
    { id: 'ending', name: 'Ending', active: true, size: { width, height } },
  ])
  const output = await acquireSceneText(current.present, 'editor-json', { session: { sessionId: 'multi', history: current } })
  try {
    const source = JSON.parse(output.value.text), opened = readSessionProject(source).history
    expect(source.editorSession.version).toBe(2)
    expect(project2DPlayhead(opened)).toEqual({ timeMs: 275, timelineId: 'timeline' })
    expect(opened.present.timelines[0].tracks[0].keyframes[0].timeMs).toBe(2390)
    expect(undoHistory(opened).present.layers[0].name).toBe('B1')
    const opening = activateProject2DScene(opened, 'main')
    expect(opening.present.layers[0].name).toBe('A1')
    expect(opening.present.timelines[0].durationMs).toBe(1000)
    const undone = undoHistory(opening)
    expect(undone.present.composition.id).toBe('Intro')
    expect(project2DPlayhead(undone)).toEqual({ timeMs: 875.5, timelineId: 'timeline' })
    expect(activateProject2DScene(opening, 'ending').present.layers[0].name).toBe('B2')
    const entry = source.editorSession.workspace2D.scenes[1]
    const savedPlayhead = entry.playhead
    entry.playhead = { timeMs: -1 }
    expect(() => readSessionProject(source)).toThrow(/playhead/)
    delete entry.playhead
    expect(project2DPlayhead(readSessionProject(source).history).timeMs).toBe(0)
    entry.playhead = savedPlayhead
    entry.id = 'main'
    expect(() => readSessionProject(source)).toThrow(/scene identity|duplicate source/)
  } finally { output.release() }
})

it('starts a new viewport with a white background and restores the previous scene appearance on return', () => {
  const source = emptyScene()
  const image = { version: 1 as const, assetId: 'paper' }
  source.composition = { ...source.composition, width: 960, height: 540, frameRate: 24, durationMs: 2500,
    backgroundColor: '#234567', backgroundFill: { type: 'image', image }, backgroundInExport: false,
    audioVolume: .4, audioMuted: true }
  source.assets = [{ id: 'paper', name: 'Paper', type: 'image', url: 'data:image/png;base64,AA==' }]
  source.layers = [newRectLayer()]
  const current = activateProject2DScene(initHistory(source), 'second', { name: 'Fresh' })
  expect(current.present.composition).toEqual({ ...emptyScene().composition,
    id: 'Fresh', width: 960, height: 540, frameRate: 24, durationMs: 2500 })
  expect(current.present.layers).toEqual([])
  expect(current.present.timelines).toHaveLength(1)
  expect(current.present.timelines[0].durationMs).toBe(2500)
  expect(current.present.assets).toBe(source.assets)
  expect(activateProject2DScene(current, 'main').present.composition).toEqual(source.composition)
})

it('adopts configured canvas and timeline settings without changing another scene', () => {
  const source = emptyScene(), initial = initHistory(source)
  const settings = { width: 960, height: 540, frameRate: 24, durationMs: 5000, backgroundColor: '#243049' }
  const created = activateProject2DScene(initial, 'motion', { name: 'Motion', settings })
  expect(created.present.composition).toMatchObject({ id: 'Motion', ...settings })
  expect(created.present.timelines[0].durationMs).toBe(5000)
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(created, 'project')))).history
  expect(reopened.present.composition).toMatchObject(settings)
  expect(activateProject2DScene(reopened, 'main').present.composition).toEqual(source.composition)
  expect(() => activateProject2DScene(initial, 'invalid', { name: 'Invalid', settings: { ...settings, width: 10000 } })).toThrow(/valid canvas/)
})

it('assigns an unused demo name on blank creation and still requires a name when renaming', () => {
  const source = emptyScene()
  source.composition.id = 'AMBER ORBIT'
  const created = activateProject2DScene(initHistory(source), 'motion', { name: ' \t ' })
  expect(created.present.composition.id).toBe('Paper Horizon')
  expect(() => renameInactiveProject2DScene(created, 'main', ' ')).toThrow(/Enter a scene name/)
})

it('saves a single scene playhead and resolves a removed timeline by fallback', () => {
  const base = emptyScene()
  const scene = { ...base, timelines: [{ ...newTimeline(), id: 'first' }, { ...newTimeline(), id: 'selected' }] }
  const initial = initHistory(scene)
  expect(rememberProject2DPlayhead(initial, { timeMs: 0, timelineId: 'first' })).toBe(initial)
  const saved = rememberProject2DPlayhead(initial, { timeMs: 500, timelineId: 'selected' })
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(saved, 'single')))).history
  expect(project2DPlayhead(reopened)).toEqual({ timeMs: 500, timelineId: 'selected' })
  const removed = pushHistory(reopened, { ...scene, timelines: [scene.timelines[0]] })
  expect(project2DPlayhead(removed)).toEqual({ timeMs: 500, timelineId: 'first' })
})

it('shares a single portable media entry and preserves inactive Redo and source versions', async () => {
  const media = assetSourcePool.create(new Blob(['project bytes'], { type: 'image/png' }))
  try {
    const base = emptyScene(), asset = { id: 'image', name: 'Image', type: 'image' as const, url: media.url }
    const a = undoHistory(pushHistory(initHistory(base), frame('A redo', 700, { ...base, assets: [asset] })))
    let b = activateProject2DScene(a, 'second', { name: 'Second' })
    b = pushHistory(b, { ...b.present, assets: [asset] })
    const lease = await acquireSceneText(b.present, 'editor-json', { session: { sessionId: 'media', history: b } })
    try {
      const source = JSON.parse(lease.value.text)
      const restored = readSessionProject(source).history
      expect(source.editorSession.media).toEqual([{ key: 'chorono-session-media:0', presentAssetIndex: 0 }])
      const first = activateProject2DScene(restored, 'main')
      expect(first.present.assets).toEqual([])
      const redone = redoHistory(first)
      expect(redone.present.layers[0].name).toBe('A redo')
      expect(redone.present.assets[0].url).toBe(restored.present.assets[0].url)
    } finally { lease.release() }
  } finally { media.release() }
})

it('keeps the latest project-owned 3D source when returning to another scene or undoing there', () => {
  const empty = emptyScene(), first = pushHistory(initHistory(empty), frame('A', 800, empty))
  const second = activateProject2DScene(first, 'second', { name: 'Second' })
  const modelAsset = { id: 'model', name: 'Model', type: 'model3d' as const, url: 'data:model/gltf-binary;base64,AA==' }
  const model = { id: 'Studio', name: 'Studio', model3d: {
    version: 1 as const, assetId: modelAsset.id, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1,
    camera: { yaw: 0, pitch: 0, distance: 3, targetX: 0, targetY: 0, targetZ: 0, fov: 45 }, lighting: { ambient: 1, key: 1 },
  } }
  const modeled = pushHistory(second, { ...second.present, assets: [modelAsset], projectModelScenes: [model] })
  const returned = activateProject2DScene(modeled, 'main')
  expect(returned.present.layers[0].name).toBe('A')
  const undone = undoHistory(returned)
  expect(undone.present.layers).toHaveLength(0)
  expect(undone.present.projectModelScenes).toEqual([model])
  expect(undone.present.assets).toEqual([modelAsset])
})

it('consumes an internal canvas once, preserves an intentional blank and reopens both scenes', () => {
  const base = { ...emptyScene(), implicitCanvas: true as const }
  const seed = initHistory(base)
  expect(project2DSceneList(seed)).toEqual([])
  const one = activateProject2DScene(seed, 'one', { name: 'Blank' })
  expect(project2DSceneList(one).map(item => item.id)).toEqual(['one'])
  expect(one.present.implicitCanvas).toBeUndefined()
  const two = activateProject2DScene(one, 'two', { name: 'Second' })
  const reopened = readSessionProject(makeSessionProject(two, crypto.randomUUID()))
  expect(project2DSceneList(reopened.history).map(item => item.id)).toEqual(['one', 'two'])
  expect(seed.present.implicitCanvas).toBe(true)
})
