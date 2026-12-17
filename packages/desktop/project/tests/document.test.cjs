const { test } = require('node:test')
const assert = require('node:assert/strict')
const { describeDocument, withSourceInfo } = require('../document.cjs')
const { sceneModes } = require('../../hub/scene-modes.cjs')
const { project2DEntries } = require('../scenes.cjs')
const { version } = require('../../package.json')

const model = { kind: '3d', id: 'stage', name: 'Stage', version: 1, model3d: { render: {} } }
const document = { id: 'paint', frames: ['a'], layers: [] }
const image = { format: 'chorono-image', version: 1, document, assets: [] }
const composition = { id: 'Album', width: 200, height: 140, durationMs: 1000, frameRate: 30 }
const base = { formatVersion: '1.0.0', composition, layers: [], assets: [], timelines: [] }

for (const [name, value, kind] of [
  ['image package', image, 'image'], ['standalone model', model, '3d'],
  ['deliberate blank', base, '2d'], ['boxed model', { ...base, layers: [{ type: 'model3d' }] }, '2d'],
  ['compatible 1.x', { ...base, formatVersion: '1.1.0' }, '2d'],
  ['image layer', { ...base, layers: [{ type: 'image' }] }, '2d'],
  ['2D mirror', { kind: '2d', version: 1, id: 'intro', source: base }, '2d'],
]) test('preserves ' + name + ' identity through repeated writes', () => {
  const frozen = structuredClone(value)
  assert.equal(describeDocument(value).kind, kind)
  const output = withSourceInfo(value, version)
  assert.equal(output.choronoSource.editorVersion, version)
  assert.equal(describeDocument(output).start.kind, kind)
  assert.deepEqual(withSourceInfo(output, version), output)
  assert.deepEqual(value, frozen)
})
for (const value of [null, {}, [], { ...base, formatVersion: '1.invalid' }, { ...base, composition: true }, { ...base, formatVersion: '2.0.0' }, { ...image, version: 2 },
  { ...image, composition }, { ...base, choronoSource: { version: 99 } },
  { ...base, choronoSource: { version: 1, kind: 'image' } }, { ...base, projectModelScenes: [model, model] },
]) test('rejects conflict or invalid source ' + JSON.stringify(value).slice(0, 120), () => {
  assert.throws(() => describeDocument(value), /Cannot open/)
})

test('empty root is internal only by explicit marker, models and editable images remain visible', () => {
  const project = withSourceInfo({ ...base, implicitCanvas: true, projectModelScenes: [model],
    assets: [{ id: 'image', editableImage: document }] }, version)
  assert.deepEqual(sceneModes(project), ['image', '3d'])
  assert.equal(project2DEntries(project).scenes.length, 0)
  assert.equal(describeDocument(project).start, undefined)
  assert.deepEqual(sceneModes(withSourceInfo(base, version)), ['2d'])
  assert.equal(project2DEntries(base).scenes.length, 1)
})

test('mixed projects keep separate IDs, route by the explicit target and refuse conflicting lists', () => {
  const first = { kind: '3d', id: model.id }
  const mixed = withSourceInfo({ ...base, mode: '2danimation', projectModelScenes: [model],
    assets: [{ id: 'image', editableImage: document }] }, version, first)
  assert.deepEqual(describeDocument(mixed).start, first)
  assert.deepEqual(sceneModes(mixed), ['image', '2d', '3d'])
  mixed.choronoSource.start.id = 'missing'
  assert.equal(describeDocument(mixed).start, undefined)
  mixed.choronoSource.documents.pop()
  assert.throws(() => describeDocument(mixed), /conflicts/)
})
