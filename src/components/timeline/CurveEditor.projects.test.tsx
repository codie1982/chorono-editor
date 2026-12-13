import { renderToStaticMarkup } from 'react-dom/server'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it } from 'vitest'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeDeleteKfCmd, makeMoveKfCmd, makeUpdateKfValueCmd } from '@/lib/editor/commands-keyframe'
import type { HistoryState } from '@/lib/editor/history'
import { IndexedDbSessionStore } from '@/lib/editor/persistence/recovery/IndexedDbSessionStore'
import { decodeCheckpoint, JOURNAL_PREFIX, writeSessionJournal } from '@/lib/editor/persistence/recovery/SessionCheckpoint'
import { restoreSessionCheckpoint } from '@/lib/editor/persistence/recovery/SessionCheckpointIO'
import { makeSessionProject, readSessionProject } from '@/lib/editor/session/SessionProject'
import { evaluateNumericTrack } from '@/lib/evaluator'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import type { ChronoScene } from '@/lib/types'
import CurveEditor from './CurveEditor'

/** Generate scalar channels with no IDs in the file. Only the incident's dimensions
 * are reproduced. No user project, renderer profile or network assets are read. */
function legacyProject(layerCount = 1, keyCount = 3) {
  const layers = Array.from({ length: layerCount }, (_, i) => ({ ...newRectLayer(), id: 'tile' + i }))
  const tracks = layers.map((layer, index) => ({
    target: 'layers.' + layer.id + '.transform.x',
    keyframes: Array.from({ length: Math.floor(keyCount / layerCount) + Number(index < keyCount % layerCount) },
      (_, i) => ({ timeMs: i * 100, value: index + i * 10, easing: { type: 'linear' } })),
  }))
  return parseSceneJson(JSON.stringify({ ...emptyScene(), layers,
    timelines: [{ id: 'main', durationMs: 2000, autoplay: false, loop: false, tracks }],
  }), true)
}

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
})

/** Mount the editor document owner, returning a reader for the latest render after each act. */
function mount(history: HistoryState) {
  let current!: EditorStateReturn
  function Host() {
    current = useEditorState(history.present, history)
    return null
  }
  act(() => { tree = create(<Host />) })
  return () => current
}

/** Render the actual curve SVG at rest. Check that each visible scalar key
 * can be addressed independently, even when several tracks have the same times. */
function draw(editor: EditorStateReturn, timelineId = 'main', selected: string[] = []) {
  const scene = editor.getCommittedScene()
  const html = renderToStaticMarkup(<CurveEditor editor={editor} scene={scene}
    selectedLayerId={scene.layers[0].id} selectedLayerIds={new Set(scene.layers.map(layer => layer.id))}
    selectedTimelineId={timelineId} currentTimeMs={0} onTimeChange={() => {}}
    selectedKfIds={new Set(selected)} onSelectKeyframes={() => {}} />)
  expect(html).not.toMatch(/NaN|Infinity/)
  const ids = Array.from(html.matchAll(/data-curve-key-id="([^"]+)"/g), match => match[1])
  expect(new Set(ids).size).toBe(ids.length)
  expect(html.match(/data-curve-key-selected="true"/g) ?? []).toHaveLength(selected.length)
  return ids
}

const metadata = { version: 1 as const, id: 'local', sequence: 1, savedAt: 100 }

it('recovers a 174-layer checkpoint and draws all 1,924 independent keys without a user edit', async () => {
  const scene = legacyProject(174, 1924)
  const record = decodeCheckpoint({ ...metadata, json: JSON.stringify(scene), assetUrls: [] })!
  const restored = await restoreSessionCheckpoint(record, new IndexedDbSessionStore(undefined))
  try {
    const editor = mount(restored.history)()
    const keys = editor.getCommittedScene().timelines[0].tracks.flatMap(track => track.keyframes)
    const ids = draw(editor)
    expect(ids).toHaveLength(1924)
    expect(new Set(ids)).toEqual(new Set(keys.map(key => key.id)))
    expect(keys.map(({ timeMs, value }) => [timeMs, value])).toEqual(
      scene.timelines[0].tracks.flatMap(track => track.keyframes.map(({ timeMs, value }) => [timeMs, value])))
    expect(editor.getRevision()).toBe(0)
    expect(editor.canUndo).toBe(false)
    expect(JSON.stringify(restored.scene)).toBe(record.json)
  } finally { restored.release() }
})

it('keeps equal-time keys on different timelines independent when retiming a selection', () => {
  const scene = legacyProject()
  scene.timelines.push({ ...structuredClone(scene.timelines[0]), id: 'alternate' })
  const current = mount(readSessionProject(scene).history)
  const main = draw(current())
  const alternate = draw(current(), 'alternate')
  expect(new Set([...main, ...alternate]).size).toBe(6)
  const target = scene.timelines[0].tracks[0].target
  act(() => current().dispatchCommand(makeMoveKfCmd('alternate', target, alternate[1], 100, 150)))
  expect(current().scene.timelines.map(t => t.tracks[0].keyframes[1].timeMs)).toEqual([100, 150])
  expect(draw(current(), 'alternate', [alternate[1]])).toEqual(alternate)
  expect(draw(current())).toEqual(main)
})

it('deletes one key from a multi-layer selection and restores its exact identity on Undo', () => {
  const current = mount(readSessionProject(legacyProject(2, 6)).history)
  const [first, second] = current().scene.timelines[0].tracks
  const key = first.keyframes[1]
  const ids = draw(current(), 'main', [key.id])
  expect(ids).toHaveLength(6)
  act(() => current().dispatchCommand(makeDeleteKfCmd('main', first.target, key)))
  expect(draw(current())).toEqual(ids.filter(id => id !== key.id))
  expect(current().scene.timelines[0].tracks[1]).toEqual(second)
  act(() => current().undo())
  expect(draw(current(), 'main', [key.id])).toEqual(ids)
})

it('persists a repaired value edit, interpolation and its Undo step through portable project reopen', () => {
  const current = mount(readSessionProject(legacyProject()).history)
  const first = () => current().getCommittedScene().timelines[0].tracks[0]
  const ids = draw(current())
  expect(evaluateNumericTrack(first(), 50)).toBe(5)
  act(() => current().dispatchCommand(makeUpdateKfValueCmd('main', first().target, ids[1], 10, 40)))
  const saved = makeSessionProject(current().getCommittedHistory(), 'portable-curve')
  const reopened = readSessionProject(parseSceneJson(JSON.stringify(saved), true))
  expect(reopened.droppedSteps).toBe(0)
  act(() => current().resetHistory(reopened.history))
  expect(draw(current())).toEqual(ids)
  expect(evaluateNumericTrack(first(), 50)).toBe(20)
  act(() => current().undo())
  expect(evaluateNumericTrack(first(), 50)).toBe(5)
  expect(draw(current())).toEqual(ids)
  act(() => current().redo())
  expect(evaluateNumericTrack(first(), 50)).toBe(20)
  expect(draw(current())).toEqual(ids)
})

it('adopts the same key identities across past and future states of a recovered local journal', async () => {
  const present = legacyProject(), past = structuredClone(present), future = structuredClone(present)
  past.timelines[0].tracks[0].keyframes[1].value = 2
  future.timelines[0].tracks[0].keyframes[1].value = 30
  const data = new Map<string, string>()
  const storage = { setItem(key: string, value: string) { data.set(key, value) } }
  expect(writeSessionJournal(storage, metadata, present, { present, past: [past], future: [future] })).toBe(true)
  const record = decodeCheckpoint(JSON.parse(data.get(JOURNAL_PREFIX + metadata.id)!))!
  const restored = await restoreSessionCheckpoint(record, new IndexedDbSessionStore(undefined))
  try {
    expect(restored.warning).toBeUndefined()
    const current = mount(restored.history)
    const ids = draw(current())
    const value = () => current().scene.timelines[0].tracks[0].keyframes[1].value
    expect(value()).toBe(10)
    act(() => current().undo())
    expect(value()).toBe(2)
    expect(draw(current())).toEqual(ids)
    act(() => current().redo())
    act(() => current().redo())
    expect(value()).toBe(30)
    expect(draw(current())).toEqual(ids)
  } finally { restored.release() }
})

it('rejects unreadable session metadata without replacing the open curve or losing pending edits', () => {
  const current = mount(readSessionProject(legacyProject()).history)
  const ids = draw(current())
  const target = current().scene.timelines[0].tracks[0].target
  act(() => current().dispatchCommand(makeMoveKfCmd('main', target, ids[1], 100, 120)))
  const before = current().getCommittedHistory()
  const invalid = JSON.stringify({ ...legacyProject(), editorSession: { version: 999 } })
  const lifetime = current().getDocumentSignal()
  expect(() => act(() => current().resetHistory(readSessionProject(parseSceneJson(invalid, true)).history)))
    .toThrow(/Unsupported project session/)
  expect(lifetime.aborted).toBe(false)
  expect(current().getCommittedHistory()).toBe(before)
  expect(draw(current())).toEqual(ids)
  expect(current().canUndo).toBe(true)
})

it('recovers the current curve with a warning if the checkpoint history format is unsupported', async () => {
  const record = decodeCheckpoint({ ...metadata, version: 2, json: JSON.stringify(legacyProject()),
    assetUrls: [], history: { version: 999 } })!
  const restored = await restoreSessionCheckpoint(record, new IndexedDbSessionStore(undefined))
  try {
    expect(restored.warning).toMatch(/History could not be restored/)
    const editor = mount(restored.history)()
    expect(editor.canUndo).toBe(false)
    expect(editor.canRedo).toBe(false)
    expect(draw(editor)).toHaveLength(3)
    expect(editor.scene.timelines[0].tracks[0].keyframes.map(key => key.value)).toEqual([0, 10, 20])
  } finally { restored.release() }
})

it('clears the prior document identity and its Undo steps when adopting a second legacy source', () => {
  const current = mount(readSessionProject(legacyProject()).history)
  const previous = current().getDocumentSignal()
  const ids = draw(current())
  const target = current().scene.timelines[0].tracks[0].target
  act(() => current().dispatchCommand(makeUpdateKfValueCmd('main', target, ids[1], 10, 80)))
  expect(current().canUndo).toBe(true)
  act(() => current().resetScene(legacyProject(1, 4)))
  expect(previous.aborted).toBe(true)
  expect(current().canUndo).toBe(false)
  expect(current().canRedo).toBe(false)
  const fresh = draw(current())
  expect(fresh).toHaveLength(4)
  expect(fresh.some(id => ids.includes(id))).toBe(false)
  expect(current().scene.timelines[0].tracks[0].keyframes[1].value).toBe(10)
})

it('does not include an uncommitted drag preview in a saved project', () => {
  const current = mount(readSessionProject(legacyProject()).history)
  const ids = draw(current())
  const preview = structuredClone(current().scene)
  preview.timelines[0].tracks[0].keyframes[1].timeMs = 137
  act(() => {
    current().beginTransaction()
    current().previewTransaction(preview)
  })
  expect(current().scene.timelines[0].tracks[0].keyframes[1].timeMs).toBe(137)
  const project = makeSessionProject(current().getCommittedHistory(), 'during-drag')
  const saved = readSessionProject(parseSceneJson(JSON.stringify(project), true)).history
  expect(saved.present.timelines[0].tracks[0].keyframes[1]).toMatchObject({ id: ids[1], timeMs: 100 })
  expect(saved.past).toHaveLength(0)
  act(() => current().cancelTransaction())
  expect(current().scene.timelines[0].tracks[0].keyframes[1].timeMs).toBe(100)
  expect(draw(current())).toEqual(ids)
})
