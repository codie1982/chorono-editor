import { expect, it } from 'vitest'
import { emptyScene, newPathStrokeLayer, newTextLayer } from '../../../defaults'
import { decodeCheckpoint, JOURNAL_PREFIX, writeSessionJournal } from './SessionCheckpoint'
import { getEditablePath } from '../../../path/editablePath'

it('restores mixed path and multiline text drafts without normalizing a legacy SVG or inventing a disk revision', () => {
  const scene = emptyScene()
  const curve = newPathStrokeLayer(), geometric = newPathStrokeLayer(), label = newTextLayer()
  const svg = 'M0 0 L15 5 C 20 10 30 -10 40 0'
  curve.pathStroke!.path = { shapeType: 'custom', customPath: svg }
  label.text!.value = 'Chorono\nÇizim'
  scene.layers = [curve, geometric, label]
  const values = new Map<string, string>()
  const storage = { setItem: (key: string, value: string) => { values.set(key, value) } }
  expect(writeSessionJournal(storage, { version: 1, id: 'legacy', sequence: 1, savedAt: 1 }, scene)).toBe(true)
  const raw = JSON.parse(values.get(JOURNAL_PREFIX + 'legacy')!)
  const draft = decodeCheckpoint(raw)!
  const restored = JSON.parse(draft.json)
  expect(restored.layers[0].pathStroke.path.customPath).toBe(svg)
  expect(getEditablePath(restored.layers[0])?.anchors).toHaveLength(3)
  expect(restored.layers[1].pathStroke.path).toEqual(geometric.pathStroke!.path)
  expect(restored.layers[2].text.value).toBe(label.text!.value)
  expect(draft).not.toHaveProperty('diskRevision')
  expect(decodeCheckpoint({ ...raw, version: 100 })).toBeNull()
})

it.each([false, true])('keeps a validated folder reference beside the local draft (dirty %s)', dirty => {
  const scene = emptyScene()
  const base = { version: 1 as const, projectId: 'session', folderKey: 'a'.repeat(64), diskRevision: 'b'.repeat(64), dirty }
  const values = new Map<string, string>()
  const storage = { setItem: (key: string, value: string) => { values.set(key, value) } }
  expect(writeSessionJournal(storage, { version: 1, id: 'tab', sessionId: 'session', sequence: 2, savedAt: 2, folderBase: base }, scene)).toBe(true)
  const record = JSON.parse(values.get(JOURNAL_PREFIX + 'tab')!)
  expect(decodeCheckpoint(record)?.folderBase).toEqual(base)
  expect(record.json).not.toContain('folderKey')
  for (const patch of [{ version: 2 }, { projectId: 'other' }, { diskRevision: '' }, { folderKey: '/path' }, { dirty: 0 }]) {
    const decoded = decodeCheckpoint({ ...record, folderBase: { ...base, ...patch } })
    expect(decoded?.folderBase).toBeUndefined()
    expect(decoded?.json).toBe(record.json)
  }
})
