import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ModelPolyOverlay } from './ModelPolyOverlay'
import { addPrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import { appendFaceExtrude } from '@/lib/model3d/modeling/poly/editPolyActions'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'

it('waits for the matching projection after an Extrude preview changes topology', () => {
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const source = addPrimitive(newModelLayer('model').model3d!, inventory, 'plane', 'plane')
  const before = evaluatePolyObject(source.modeling!.objects[0]).mesh
  const next = appendFaceExtrude(source, 'plane', 'f0', 2, 'preview')
  const mesh = evaluatePolyObject(next.modeling!.objects[0]).mesh
  const projection = { vertices: Object.fromEntries(before.vertices.map(vertex => [vertex.id, { x: 0, y: 0, depth: 0 }])), visibleFaces: ['f0'] }
  expect(renderToStaticMarkup(<ModelPolyOverlay mesh={mesh} projection={projection} selection={{ objectId: 'plane', mode: 'polygon', ids: ['f0'], sourceFingerprint: 'source' }} width={400} height={300} />)).toBe('')
})
