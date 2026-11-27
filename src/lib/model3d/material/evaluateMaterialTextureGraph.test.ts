import { expect, it } from 'vitest'
import { DEFAULT_MATERIAL_GRAPH, DEFAULT_MATERIAL_UV, connectMaterialPorts, validMaterialGraph, type MaterialGraph } from './materialGraph'
import { evaluateMaterialTextureGraph, materialUvAffine } from './evaluateMaterialTextureGraph'

it('evaluates typed image, UV and data-channel links independently of legacy colors', () => {
  const uv = { ...DEFAULT_MATERIAL_UV, set: 1, offsetU: .2, rotation: 90, pivotU: .5, scaleV: .5 }
  let graph: MaterialGraph = { ...DEFAULT_MATERIAL_GRAPH, version: 2, nodes: [
    { id: 'uv', kind: 'uvTransform', transform: uv },
    { id: 'pic', kind: 'bitmap', image: 2 },
    { id: 'blue', kind: 'channelExtract', channel: 'b' },
  ] }
  graph = connectMaterialPorts(graph, { node: 'uv', port: 'uv' }, { node: 'pic', port: 'uv' })!
  graph = connectMaterialPorts(graph, { node: 'pic', port: 'image' }, { node: 'output', port: 'map' })!
  graph = connectMaterialPorts(graph, { node: 'pic', port: 'data' }, { node: 'blue', port: 'data' })!
  graph = connectMaterialPorts(graph, { node: 'blue', port: 'scalar' }, { node: 'output', port: 'roughnessMap' })!
  expect(validMaterialGraph(graph)).toBe(true)
  expect(validMaterialGraph({ ...graph, version: 1 })).toBe(false)
  expect(connectMaterialPorts(graph, { node: 'pic', port: 'image' }, { node: 'output', port: 'roughness' })).toBeUndefined()
  expect(connectMaterialPorts(graph, { node: 'pic', port: 'image' }, { node: 'blue', port: 'data' })).toBeUndefined()
  expect(evaluateMaterialTextureGraph(graph).output).toEqual({ map: { image: 2, uv }, roughnessMap: { image: 2, uv, channel: 'b' } })
  const disconnected = { ...graph, links: graph.links.filter(link => link.to.node !== 'blue') }
  expect(evaluateMaterialTextureGraph(disconnected).output).toEqual({ map: { image: 2, uv } })
})

it('scales before rotating and folds a non-origin pivot into the glTF offset', () => {
  const [a, b, tx, d, e, ty] = materialUvAffine({
    ...DEFAULT_MATERIAL_UV, pivotU: .5, pivotV: .25, offsetU: .2, offsetV: -.1, scaleU: 2, scaleV: .5, rotation: 90,
  })
  expect(a * .5 + b * .25 + tx).toBeCloseTo(.7)
  expect(d * .5 + e * .25 + ty).toBeCloseTo(.15)
  expect(a * .75 + b * .25 + tx).toBeCloseTo(.7)
  expect(d * .75 + e * .25 + ty).toBeCloseTo(.65)
})
