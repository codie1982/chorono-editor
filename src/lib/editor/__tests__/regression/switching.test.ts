import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../../defaults'
import { initHistory, pushHistory, undoHistory } from '../../history'
import { activateProject2DScene, duplicateProject2DScene, project2DPlayhead, renameInactiveProject2DScene,
  removeProject2DScene, restoreProject2DScene } from '../../session/Project2DWorkspace'
import { makeSessionProject, readSessionProject } from '../../session/SessionProject'

/** A and B deliberately share the source layer ID. */
function workspace() {
  const scene = emptyScene()
  scene.composition.id = 'A'
  const source = pushHistory(initHistory(scene), { ...scene, layers: [{ ...newRectLayer(), id: 'shared' }] })
  return { ...source, workspace2D: duplicateProject2DScene(source, 'main', 'B') }
}

it.each(['', '  ', 'x'.repeat(81), 'a', 'A ', 'a\nb', 'a\u007fb', 'a\u0000b'])('rejects an invalid inactive rename %j atomically', name => {
  const source = workspace()
  const before = structuredClone(source)
  expect(() => renameInactiveProject2DScene(source, 'B', name)).toThrow(/name/)
  expect(source).toEqual(before)
})

it.each([['start', 0], ['fractional', 12.5], ['interior', 180], ['end', 1000]] as const)(
  'keeps the %s bookmark and its own Undo stack through a project round trip', (_, timeMs) => {
    const source = workspace()
    const b = activateProject2DScene(source, 'B', { playhead: { timeMs } })
    expect(b.past).toHaveLength(0)
    const file = JSON.stringify(makeSessionProject(b, 'switch'))
    const reopened = readSessionProject(JSON.parse(file)).history
    const a = activateProject2DScene(reopened, 'main')
    expect(project2DPlayhead(a).timeMs).toBe(timeMs)
    expect(undoHistory(a).present.layers).toHaveLength(0)
    expect(reopened.present.layers[0].id).toBe('shared')
  })

it.each(['main', 'B'])('restores the removed %s scene in its original slot without activating it', id => {
  const { history, removed } = removeProject2DScene(workspace(), id, { timeMs: 12 })
  const restored = restoreProject2DScene(history, removed)
  expect(restored.scenes.map(entry => entry.id)).toEqual(['main', 'B'])
  expect(restored.activeId).not.toBe(id)
  expect(activateProject2DScene({ ...history, workspace2D: restored }, id).present.layers[0].id).toBe('shared')
})

it.each(Object.entries({ width: -1, height: 10.5, backgroundColor: '#abc', frameRate: 0, durationMs: -5 }))(
  'rejects a new scene with invalid %s and keeps the original workspace', (field, value) => {
    const source = workspace()
    const before = structuredClone(source)
    const settings = { ...source.present.composition, [field]: value }
    expect(() => activateProject2DScene(source, 'third', { name: 'C', settings })).toThrow(/canvas/)
    expect(source).toEqual(before)
  })

it('keeps a renamed inactive scene out of the active Undo stack', () => {
  const source = workspace()
  const renamed = renameInactiveProject2DScene(source, 'B', 'Cafe\u0301')
  expect(renamed.past).toBe(source.past)
  const other = activateProject2DScene(renamed, 'B')
  expect(other.present.composition.id).toBe('Café')
  expect(undoHistory(other).present.composition.id).toBe('A Copy')
})
