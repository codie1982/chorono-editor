import { expect, it } from 'vitest'
import { assetSourcePool } from '../../asset/sources'
import { emptyScene, newRectLayer, newTimeline } from '../../defaults'
import { acquireSceneText } from '../../export/text'
import type { ChronoScene } from '../../types'
import { initHistory, pushHistory, redoHistory, undoHistory } from '../history'
import { activateProject2DScene, project2DSceneList, renameInactiveProject2DScene } from './Project2DWorkspace'
import { readSessionProject } from './SessionProject'

/** A and B deliberately reuse timelines and layer IDs to exercise scope. */
function frame(name: string, time: number, scene = emptyScene()): ChronoScene {
  const layer = { ...newRectLayer(), id: 'rect', name }
  const timeline = { ...newTimeline(), id: 'timeline', durationMs: time,
    tracks: [{ id: 'track', target: 'layers.rect.opacity', keyframes: [{ id: 'key', timeMs: time - 10, value: 0.5, easing: { type: 'linear' as const } }] }] }
  return { ...scene, layers: [layer], timelines: [timeline] }
}

it('isolates timelines and both Undo/Redo stacks across switching and portable reopen', async () => {
  const empty = emptyScene(), intro = { ...empty, composition: { ...empty.composition, id: 'Intro' } }
  let current = undoHistory(pushHistory(pushHistory(initHistory(intro), frame('A1', 1000, intro)), frame('A2', 1100, intro)))
  expect(() => activateProject2DScene(current, 'duplicate', { name: ' intro ' })).toThrow(/already uses/)
  current = activateProject2DScene(current, 'ending', { name: 'Ending' })
  expect(current.present.layers).toHaveLength(0)
  expect(current.present.timelines).toHaveLength(1)
  expect(current.past).toHaveLength(0)
  current = pushHistory(current, frame('B1', 2100, current.present))
  current = pushHistory(current, frame('B2', 2400, current.present))
  current = renameInactiveProject2DScene(current, 'main', 'Opening')
  expect(project2DSceneList(current)).toEqual([
    { id: 'main', name: 'Opening', active: false }, { id: 'ending', name: 'Ending', active: true },
  ])
  const output = await acquireSceneText(current.present, 'editor-json', { session: { sessionId: 'multi', history: current } })
  try {
    const source = JSON.parse(output.value.text), opened = readSessionProject(source).history
    expect(source.editorSession.version).toBe(2)
    expect(opened.present.timelines[0].tracks[0].keyframes[0].timeMs).toBe(2390)
    expect(undoHistory(opened).present.layers[0].name).toBe('B1')
    const opening = activateProject2DScene(opened, 'main')
    expect(opening.present.layers[0].name).toBe('A1')
    expect(opening.present.timelines[0].durationMs).toBe(1000)
    expect(undoHistory(opening).present.composition.id).toBe('Intro')
    expect(activateProject2DScene(opening, 'ending').present.layers[0].name).toBe('B2')
    source.editorSession.workspace2D.scenes[1].id = 'main'
    expect(() => readSessionProject(source)).toThrow(/scene identity|duplicate source/)
  } finally { output.release() }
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
