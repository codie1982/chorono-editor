import { decodeMaterialColor, encodeMaterialColor, mixMaterialColor, type MaterialColor } from './materialColor'
import { DEFAULT_MATERIAL_GRAPH, SURFACE_PORTS, type MaterialGraph, type MaterialPortRef } from './materialGraph'
import { evaluateMaterialStack, type MaterialNode } from './materialStack'

interface MaterialGraphSource { color: string; roughness: number; metalness: number; specular?: number; stack?: readonly MaterialNode[]; graph?: MaterialGraph }
type MaterialPortValue = MaterialColor | number
const black = decodeMaterialColor('#000000'), white = decodeMaterialColor('#ffffff')

/** Sample the existing base (including legacy layers) and evaluate a validated graph.
 * Color values stay linear throughout the graph. A disconnected material input
 * inherits its base value. A disconnected Mix uses black for Color 1 and white
 * for Color 2. The closure caches ports for this sample only. */
export function evaluateMaterialGraph(surface: MaterialGraphSource) {
  const graph = surface.graph ?? DEFAULT_MATERIAL_GRAPH
  const base = evaluateMaterialStack(surface)
  const baseValues = { ...base, color: decodeMaterialColor(base.color), specular: surface.specular ?? 1 }
  const nodes = new Map(graph.nodes.map(node => [node.id, node]))
  const linkFor = new Map(graph.links.map(link => [`${link.to.node}.${link.to.port}`, link.from]))
  const samples = new Map<string, MaterialPortValue>()
  /** Return a linked input's value. The caller supplies the node-specific fallback. */
  const input = (to: MaterialPortRef) => {
    const from = linkFor.get(`${to.node}.${to.port}`)
    return from && value(from)
  }
  /** Sample a typed node output without mutating portable source data. */
  const value = (from: MaterialPortRef): MaterialPortValue | undefined => {
    const key = `${from.node}.${from.port}`
    const existing = samples.get(key)
    if (existing !== undefined) return existing
    const node = nodes.get(from.node)
    let result: MaterialPortValue | undefined
    if (from.node === 'base') result = baseValues[from.port as keyof typeof baseValues]
    else if (node?.kind === 'color') result = decodeMaterialColor(node.color)
    else if (node?.kind === 'number') result = node.value
    else if (node?.kind === 'material') result = from.port === 'color'
      ? decodeMaterialColor(node.color) : node[from.port as 'specular' | 'roughness' | 'metalness']
    else if (node?.kind === 'mix') {
      const a = input({ node: node.id, port: 'color1' })
      const b = input({ node: node.id, port: 'color2' })
      result = mixMaterialColor(typeof a === 'object' ? a : black, typeof b === 'object' ? b : white, node.factor)
    }
    if (result !== undefined) samples.set(key, result)
    return result
  }
  const output = {
    color: encodeMaterialColor((input({ node: 'output', port: SURFACE_PORTS[0].id }) as MaterialColor | undefined) ?? baseValues.color),
    specular: Number(input({ node: 'output', port: 'specular' }) ?? baseValues.specular),
    roughness: Number(input({ node: 'output', port: 'roughness' }) ?? baseValues.roughness),
    metalness: Number(input({ node: 'output', port: 'metalness' }) ?? baseValues.metalness),
  }
  return { output, value, input }
}
