import { expect, it } from 'vitest'
import { emptyScene, newRectLayer, newTextLayer } from '../../../defaults'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { initHistory, pushHistory } from '../../history'
import { makeSessionProject, readSessionProject } from '../../session/SessionProject'
import { sessionRecordKey } from '../../session/sessionIdentity'

/** Simulate exchanging a file between two processes without shared object references. */
function openFile(data: unknown) {
  return readSessionProject(parseSceneJson(JSON.stringify(data), true))
}

it.each(Object.entries({
  formatVersion: '2.0', composition: [], layers: {}, assets: null, timelines: true, triggers: 'click',
  parameters: {}, bindings: false, missingVersion: undefined, missingComposition: undefined,
}))('rejects a damaged envelope at %s before adopting any project', (field, value) => {
  const property = field === 'missingVersion' ? 'formatVersion' : field === 'missingComposition' ? 'composition' : field
  expect(() => openFile({ ...emptyScene(), [property]: value })).toThrow(/scene/i)
})

it.each(Object.entries({
  'future version': { version: 4 }, 'absent session ID': { sessionId: undefined }, 'numeric ID': { sessionId: 7 },
  'missing history': { history: null }, 'non-array media': { media: {} },
  'bad media reference': { media: [{ key: 'invalid' }] },
  'negative source index': { media: [{ key: 'chorono-session-media:0', presentAssetIndex: -1 }] },
  'missing source asset': { media: [{ key: 'chorono-session-media:0', presentAssetIndex: 0 }] },
  'external history reference': { media: [{ key: 'chorono-session-media:1', dataUrl: 'https://invalid.example/file' }] },
  'duplicate media binding': { media: Array(2).fill({ key: 'chorono-session-media:2', dataUrl: 'data:,ok' }) },
}))('refuses %s in the editor session', (_, change) => {
  const project = makeSessionProject(initHistory(emptyScene()), 'local')
  expect(() => openFile({ ...project, editorSession: { ...project.editorSession, ...change } })).toThrow(/session|history|media/i)
  expect(openFile(project).sessionId).toBe('local')
})

it.each(['', 'embedded space', 'a/b', 'a\\b', '..', 'x'.repeat(101), 'ş', 'x\ny', 'a:b', '👁'])(
  'refuses to alias a project or recovery slot for invalid session %j', id => {
    expect(() => makeSessionProject(initHistory(emptyScene()), id)).toThrow(/session ID/)
    expect(() => sessionRecordKey(id, 'valid')).toThrow(/slot/)
    expect(() => sessionRecordKey('valid', id)).toThrow(/slot/)
  })

it.each(Object.entries({
  unicode: { layers: [{ ...newTextLayer(), name: 'İstanbul • 🌙' }] },
  invisible: { layers: [{ ...newRectLayer(), visible: false }] },
  transparent: { layers: [{ ...newRectLayer(), opacity: 0 }] },
  locked: { layers: [{ ...newRectLayer(), locked: true }] },
  'reflected scale': { layers: [{ ...newRectLayer(), transform: { ...newRectLayer().transform, scaleX: -1 } }] },
  'fractional origin': { layers: [{ ...newRectLayer(), transform: { ...newRectLayer().transform, x: -0.125 } }] },
  'local media': { assets: [{ id: 'a', name: 'image', type: 'image', url: 'data:image/png;base64,AA==' }] },
  'empty guides': { editorGuides: { version: 1, guides: [] } },
  'future metadata': { customMetadata: { flags: [false, null, 0] } },
  'bounded name': { composition: { ...emptyScene().composition, id: 'X'.repeat(80) } },
}))('preserves %s in present and historical portable source', (_, fields) => {
  const scene = parseSceneJson(JSON.stringify({ ...emptyScene(), ...fields }), true)
  const history = pushHistory(initHistory(scene), { ...scene, composition: { ...scene.composition, durationMs: 4321 } })
  const reopened = openFile(makeSessionProject(history, 'A'.repeat(100)))
  expect(reopened.history.present).toEqual(history.present)
  expect(reopened.history.past).toEqual([scene])
  expect(reopened.history.present).not.toHaveProperty('editorSession')
  expect(reopened.droppedSteps).toBe(0)
})
