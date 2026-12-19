const { test } = require('node:test')
const assert = require('node:assert/strict')
const { faceKey } = require('./toonMaterials.cjs')

test('Face Shadow resolves authored light IDs and rejects ambiguous or fill references', () => {
  const node = id => ({ extensions: { KHR_lights_punctual: { light: 0 } }, extras: { choronoLight: { id } } })
  const doc = { nodes: [{}, node('adaKey'), node('glow')] }
  const scene = { lights: [
    { id: 'source-light-0', kind: 'directional', role: 'key' },
    { id: 'source-light-1', kind: 'point', role: 'fill' },
  ] }
  assert.equal(faceKey(doc, scene, 'adaKey'), 'source-light-0')
  assert.equal(faceKey(doc, scene, '@key'), '@key')
  assert.equal(faceKey(doc, scene, 'source-light-0'), 'source-light-0')
  assert.throws(() => faceKey(doc, scene, 'glow'), /directional/)
  doc.nodes[2] = node('adaKey')
  assert.throws(() => faceKey(doc, scene, 'adaKey'), /directional/)
})
