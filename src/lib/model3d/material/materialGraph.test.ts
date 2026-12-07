import { MeshPhysicalMaterial, MeshStandardMaterial, Texture } from 'three'
import { describe, expect, it } from 'vitest'
import { evaluateMaterialGraph } from './evaluateMaterialGraph'
import { connectMaterialPorts, DEFAULT_MATERIAL_GRAPH, MATERIAL_GRAPH_POSITION_LIMIT, SURFACE_PORTS, materialGraphForEditing, materialGraphPorts, validMaterialGraph, type MaterialGraph } from './materialGraph'
import { applyPbrSurface, cloneMaterialForPose, validPbrSurface } from './pbrSurface'

const base = { color: '#404040', roughness: .37, metalness: .2, opacity: 1 }
const graph: MaterialGraph = { ...DEFAULT_MATERIAL_GRAPH, nodes: [
  { id: 'red', kind: 'color', color: '#ff0000' }, { id: 'blue', kind: 'color', color: '#0000ff' },
  { id: 'blend', kind: 'mix', factor: .5 }, { id: 'finish', kind: 'number', channel: 'specular', value: .35 },
] }

/** Construct the same four port links the editor commits from individual gestures. */
function wiredGraph(): MaterialGraph {
  let result = connectMaterialPorts(graph, { node: 'red', port: 'color' }, { node: 'blend', port: 'color1' })!
  result = connectMaterialPorts(result, { node: 'blue', port: 'color' }, { node: 'blend', port: 'color2' })!
  result = connectMaterialPorts(result, { node: 'blend', port: 'color' }, { node: 'output', port: 'color' })!
  return connectMaterialPorts(result, { node: 'finish', port: 'value' }, { node: 'output', port: 'specular' })!
}

describe('typed material graph', () => {
  it('exposes independent ports and mixes two color sources in linear light', () => {
    expect(materialGraphPorts('color', 'input')).toHaveLength(0)
    expect(materialGraphPorts('color', 'output')).toHaveLength(1)
    expect(materialGraphPorts('mix', 'input').map(port => port.label)).toEqual(['Color 1', 'Color 2'])
    const graph = JSON.parse(JSON.stringify(wiredGraph()))
    expect(validPbrSurface({ ...base, graph })).toBe(true)
    expect(evaluateMaterialGraph({ ...base, graph }).output).toEqual({ color: '#bc00bc', roughness: .37, metalness: .2, specular: .35 })
  })

  it('exposes map inputs immediately and omits only redundant Base Material wires in the editor', () => {
    const legacy: MaterialGraph = { ...DEFAULT_MATERIAL_GRAPH,
      links: SURFACE_PORTS.map(({ id }) => ({ from: { node: 'base', port: id }, to: { node: 'output', port: id } })) }
    const meaningful = { from: { node: 'base', port: 'roughness' }, to: { node: 'output', port: 'metalness' } }
    const saved = connectMaterialPorts(legacy, meaningful.from, meaningful.to)!
    const editable = materialGraphForEditing(saved)
    expect(materialGraphForEditing()).toMatchObject({ version: 2, nodes: [], links: [] })
    expect(materialGraphPorts('output', 'input', editable.version).map(port => port.id)).toContain('map')
    expect(editable.links).toEqual([meaningful])
    expect(saved.links).toHaveLength(SURFACE_PORTS.length)
    expect(validMaterialGraph(editable)).toBe(true)
    expect(evaluateMaterialGraph({ ...base, graph: editable }).output).toEqual(evaluateMaterialGraph({ ...base, graph: saved }).output)
  })

  it('allows fan-out and rejects mismatched sockets and cycles', () => {
    const legacy = { ...graph, links: SURFACE_PORTS.map(({ id }) => ({ from: { node: 'base', port: id }, to: { node: 'output', port: id } })) }
    const first = connectMaterialPorts(legacy, { node: 'base', port: 'color' }, { node: 'blend', port: 'color1' })!
    expect(first.links.filter(link => link.from.node === 'base' && link.from.port === 'color')).toHaveLength(2)
    expect(connectMaterialPorts(first, { node: 'base', port: 'specular' }, { node: 'blend', port: 'color2' })).toBeUndefined()
    expect(connectMaterialPorts(first, { node: 'blend', port: 'color' }, { node: 'blend', port: 'color2' })).toBeUndefined()
    expect(validMaterialGraph({ ...first, links: [...first.links, first.links[0]] })).toBe(false)
  })

  it('preserves card placement in portable source without changing material evaluation', () => {
    const wired = wiredGraph()
    const graph = { ...wired, positions: { base: { x: -40, y: 0 }, blend: { x: 320, y: 150 }, 'image:map': { x: 50, y: 490 } } }
    expect(validMaterialGraph(JSON.parse(JSON.stringify(graph)))).toBe(true)
    expect(evaluateMaterialGraph({ ...base, graph }).output).toEqual(evaluateMaterialGraph({ ...base, graph: wired }).output)
    expect(validMaterialGraph({ ...graph, positions: { deleted: { x: 0, y: 0 } } })).toBe(false)
    expect(validMaterialGraph({ ...graph, positions: { blend: { x: MATERIAL_GRAPH_POSITION_LIMIT + 1, y: 0 } } })).toBe(false)
  })

  it('preserves legacy layer evaluation and passes graph output to physical materials', () => {
    const stack = [{ id: 'old', kind: 'color' as const, color: '#ff0000', enabled: true, mix: 1 }]
    expect(evaluateMaterialGraph({ ...base, stack }).output.color).toBe('#ff0000')
    const source = new MeshStandardMaterial({ map: new Texture() })
    const material = cloneMaterialForPose(source) as MeshPhysicalMaterial
    applyPbrSurface(material, { ...base, graph: wiredGraph() }, source)
    expect(material).toBeInstanceOf(MeshPhysicalMaterial)
    expect(material.map).toBe(source.map)
    expect(material.color.getHexString()).toBe('bc00bc')
    expect(material.specularIntensity).toBe(.35)
    applyPbrSurface(material, base, source)
    expect(material.specularIntensity).toBe(1)
    material.dispose(); source.map?.dispose(); source.dispose()
  })
})
