import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeMoveKfCmd } from '@/lib/editor/commands-keyframe'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { createLegacyKeyframeNormalizer } from '@/lib/timeline/legacyKeyframeIds'
import type { ChronoScene } from '@/lib/types'
import { useEditorState, type EditorStateReturn } from './useEditorState'

/** Parse a real legacy JSON shape with two unaddressed keys and one authored ID. */
function legacyScene() {
  return parseSceneJson(JSON.stringify({
    ...emptyScene(), layers: [{ ...newRectLayer(), id: 'card' }],
    timelines: [{ id: 'main', durationMs: 1000, autoplay: false, loop: false, tracks: [
      { target: 'layers.card.transform.x', keyframes: [
        { timeMs: 0, value: 0, easing: { type: 'linear' } },
        { id: '', timeMs: 500, value: 40, easing: { type: 'linear' } },
        { id: 'authored', timeMs: 1000, value: 90, easing: { type: 'linear' } },
      ] },
    ] }],
  }), true)
}

const keys = (scene: ChronoScene) => scene.timelines[0].tracks[0].keyframes

it('repairs missing key identities on load and preserves them through editing, undo and reopen', () => {
  const input = legacyScene()
  let editor!: EditorStateReturn, tree!: ReactTestRenderer
  function Host() { editor = useEditorState(input); return null }
  act(() => { tree = create(<Host />) })
  try {
    const current = () => keys(editor.getCommittedScene())
    const ids = () => current().map(key => key.id)
    const repaired = ids()
    expect(new Set(repaired).size).toBe(3)
    expect(repaired.every(Boolean)).toBe(true)
    expect(repaired[2]).toBe('authored')
    expect(keys(input)[0]).not.toHaveProperty('id')
    expect(editor.getRevision()).toBe(0)
    expect(editor.canUndo).toBe(false)
    act(() => editor.dispatchCommand(makeMoveKfCmd('main', 'layers.card.transform.x', repaired[1], 500, 750)))
    expect(current().map(key => key.timeMs)).toEqual([0, 750, 1000])
    expect(ids()).toEqual(repaired)
    act(() => editor.undo())
    expect(current().map(key => key.timeMs)).toEqual([0, 500, 1000])
    act(() => editor.redo())
    const saved = parseSceneJson(JSON.stringify(editor.getCommittedScene()), true)
    act(() => editor.resetScene(saved))
    expect(ids()).toEqual(repaired)
    expect(current()[1].timeMs).toBe(750)
    act(() => editor.resetHistory({ present: legacyScene(), past: [legacyScene()], future: [legacyScene()] }))
    const restored = ids()
    expect(restored.every(Boolean)).toBe(true)
    act(() => editor.redo())
    expect(ids()).toEqual(restored)
    act(() => editor.undo())
    act(() => editor.undo())
    expect(ids()).toEqual(restored)
  } finally { act(() => tree.unmount()) }
})

it('keeps equal-time keys distinct and leaves current scenes unchanged', () => {
  const source = legacyScene()
  keys(source)[1].timeMs = 0
  const normalize = createLegacyKeyframeNormalizer()
  const repaired = normalize(source)
  expect(new Set(keys(repaired).map(key => key.id)).size).toBe(3)
  expect(keys(repaired).map(({ timeMs, value }) => [timeMs, value])).toEqual([[0, 0], [0, 40], [1000, 90]])
  expect(normalize(repaired)).toBe(repaired)
  expect(keys(repaired)[2]).toBe(keys(source)[2])
})
