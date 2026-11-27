import { expect, it } from 'vitest'
import { DEFAULT_MATERIAL_GRAPH, DEFAULT_MATERIAL_UV, connectMaterialPorts, validMaterialGraph, type MaterialGraph } from './materialGraph'
import { evaluateMaterialTextureGraph, materialUvAffine } from './evaluateMaterialTextureGraph'
import { applyMaterialImageMask, blendMaterialImagePixels, fillMaterialImageChannel } from './materialImageBlend'
import { evaluateMaterialGraph } from './evaluateMaterialGraph'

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

it('uses existing uniform color links inside a sampled mix and builds one shared recipe per node', () => {
  let graph: MaterialGraph = { ...DEFAULT_MATERIAL_GRAPH, version: 2, nodes: [
    { id: 'pic', kind: 'bitmap', image: 0 },
    { id: 'red', kind: 'color', color: '#ff0000' },
    { id: 'mix', kind: 'mix', factor: .5 },
    { id: 'over', kind: 'compositeColor', opacity: .42 },
  ] }
  const link = (node: string, port: string, target: string, input: string) =>
    { graph = connectMaterialPorts(graph, { node, port }, { node: target, port: input })! }
  link('pic', 'image', 'mix', 'image1')
  link('red', 'color', 'mix', 'color2')
  link('pic', 'image', 'over', 'background')
  link('mix', 'image', 'over', 'foreground')
  link('over', 'image', 'output', 'map')
  const graphSample = evaluateMaterialGraph({ graph, color: '#ffffff', roughness: .5, metalness: 0 })
  const textures = evaluateMaterialTextureGraph(graph, graphSample.input)
  expect(textures.output.map).toEqual({ operation: 'composite', amount: .42, first: { image: 0 },
    second: { operation: 'mix', amount: .5, first: { image: 0 }, second: [1, 0, 0, 1] } })
  expect(textures.output.map).toBe(textures.preview('over'))
  expect(textures.preview('mix')).toMatchObject({ first: textures.preview('pic') })
})

it('mixes images in linear light and composites straight alpha across layers', () => {
  const out = new Uint8ClampedArray(4)
  blendMaterialImagePixels(out, Uint8ClampedArray.of(255, 0, 0, 255), [0, 0, 1, 1], .5, 'mix')
  expect(Array.from(out)).toEqual([188, 0, 188, 255])
  blendMaterialImagePixels(out, [0, 0, 1, .5], [1, 0, 0, .5], 1, 'composite')
  expect(Array.from(out)).toEqual([213, 0, 156, 191])
  blendMaterialImagePixels(out, [1, 0, 0, 0], [1, 1, 1, 0], 1, 'composite')
  expect(Array.from(out)).toEqual([0, 0, 0, 0])
})

it('accepts bitmap alpha or an extracted channel as coverage and keeps normal data on its own typed port', () => {
  let graph: MaterialGraph = { ...DEFAULT_MATERIAL_GRAPH, version: 2, nodes: [
    { id: 'picture', kind: 'bitmap', image: 1 },
    { id: 'reader', kind: 'channelExtract', channel: 'g' },
    { id: 'mask', kind: 'mask' },
    { id: 'normal', kind: 'normalDecode', convention: 'directx', strength: 1.6 },
  ] }
  const link = (node: string, port: string, target: string, input: string) =>
    { graph = connectMaterialPorts(graph, { node, port }, { node: target, port: input })! }
  link('picture', 'image', 'mask', 'image')
  link('picture', 'alpha', 'mask', 'coverage')
  link('mask', 'image', 'output', 'map')
  link('picture', 'data', 'normal', 'data')
  link('normal', 'normal', 'output', 'normalMap')
  const first = evaluateMaterialTextureGraph(graph)
  expect(first.output.map).toEqual({ operation: 'mask', color: { image: 1 }, coverage: { image: 1, channel: 'a' } })
  expect(first.output.normalMap).toEqual({ image: 1, normal: { convention: 'directx', strength: 1.6 } })
  link('picture', 'data', 'reader', 'data')
  link('reader', 'scalar', 'mask', 'coverage')
  expect(evaluateMaterialTextureGraph(graph).output.map).toMatchObject({ coverage: { image: 1, channel: 'g' } })
  expect(connectMaterialPorts(graph, { node: 'normal', port: 'normal' }, { node: 'mask', port: 'coverage' })).toBeUndefined()
  expect(connectMaterialPorts(graph, { node: 'picture', port: 'image' }, { node: 'output', port: 'normalMap' })).toBeUndefined()
})

it('multiplies existing alpha by raw coverage without changing straight RGB or the source mask', () => {
  const source = Uint8ClampedArray.of(200, 120, 40, 128, 11, 22, 33, 0, 8, 9, 10, 255)
  const bitmap = Uint8ClampedArray.of(55, 12, 230, 128, 244, 0, 33, 255, 11, 12, 13, 0)
  const coverage = bitmap.slice()
  fillMaterialImageChannel(coverage, 3)
  applyMaterialImageMask(source, coverage)
  expect(Array.from(source)).toEqual([200, 120, 40, 64, 11, 22, 33, 0, 8, 9, 10, 0])
  expect(Array.from(bitmap)).toEqual([55, 12, 230, 128, 244, 0, 33, 255, 11, 12, 13, 0])
})
