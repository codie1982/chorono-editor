import { describe, expect, it } from 'vitest'
import { DEFAULT_MATERIAL_GRAPH, validMaterialGraph } from '@/lib/model3d/material/materialGraph'
import { compatibleMaterialNodePorts, createMaterialNode, type MaterialEndpoint } from './materialNodeCreation'
import type { ModelMaterialTarget } from './modelMaterialTarget'

const graph = {
  ...DEFAULT_MATERIAL_GRAPH,
  links: [{ from: { node: 'base', port: 'color' }, to: { node: 'output', port: 'color' } }],
}
const target: ModelMaterialTarget = {
  title: 'Test material', keyRoot: 'test', surface: { color: '#14648c', roughness: .3, metalness: .2, opacity: 1, graph },
  apply() { throw new Error('The test inspects the unapplied patch.') },
}
const input: MaterialEndpoint = { ref: { node: 'output', port: 'color' }, direction: 'in', type: 'color' }

describe('material graph cable insertion', () => {
  it('matches exact types in the opposite direction and enumerates multiple compatible sockets', () => {
    expect(compatibleMaterialNodePorts('color', 1, input).map(port => port.id)).toEqual(['color'])
    expect(compatibleMaterialNodePorts('roughness', 1, input)).toEqual([])
    expect(compatibleMaterialNodePorts('mix', 1, { ref: { node: 'base', port: 'color' }, direction: 'out', type: 'color' })
      .map(port => port.id)).toEqual(['color1', 'color2'])
  })

  it('places and connects one node in a single patch and keeps the previous source graph intact', () => {
    const position = { x: -30, y: 88 }
    const added = createMaterialNode(target, { kind: 'color' }, position, { origin: input, newPort: 'color' })?.patch.graph
    const id = added?.nodes[0]?.id
    expect(validMaterialGraph(added)).toBe(true)
    expect(added?.links).toEqual([{ from: { node: id, port: 'color' }, to: input.ref }])
    expect(added?.positions?.[id!]).toEqual(position)
    expect(graph.links[0].from.node).toBe('base')
    expect(graph.nodes).toEqual([])
  })

  it('connects a map directly to a new Material Output in one edit', () => {
    const fresh: ModelMaterialTarget = { ...target, surface: { ...target.surface, graph: undefined } }
    const origin: MaterialEndpoint = { ref: { node: 'output', port: 'map' }, direction: 'in', type: 'texture-color' }
    const result = createMaterialNode(fresh, { kind: 'mix' }, { x: -80, y: 20 }, { origin, newPort: 'image' })?.patch.graph
    expect(result?.nodes.map(node => node.kind)).toEqual(['mix'])
    expect(result?.links).toEqual([{ from: { node: result?.nodes[0].id, port: 'image' }, to: origin.ref }])
    expect(validMaterialGraph(result)).toBe(true)
  })

  it('rejects stale inputs and mismatched ports without leaving an orphan', () => {
    expect(createMaterialNode(target, { kind: 'specular' }, undefined, { origin: input, newPort: 'value' })).toBeUndefined()
    expect(createMaterialNode(target, { kind: 'color' }, undefined,
      { origin: { ...input, ref: { ...input.ref, node: 'removed' } }, newPort: 'color' })).toBeUndefined()
  })
})
