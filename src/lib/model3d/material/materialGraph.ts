import { MODEL_TEXTURE_INPUTS } from './materialTextureInputs'

export const MAX_MATERIAL_GRAPH_NODES = 24
export const MATERIAL_GRAPH_POSITION_LIMIT = 16_384

export type MaterialGraphKind = 'base' | 'output' | 'color' | 'mix' | 'number' | 'material' | 'bitmap' | 'uvTransform' | 'channelExtract' | 'compositeColor' | 'mask' | 'normalDecode' | 'checker' | 'noise' | 'layerStack' | 'projectImage'
export const MATERIAL_IMAGE_CHANNELS = ['r', 'g', 'b', 'a'] as const
export type MaterialImageChannel = typeof MATERIAL_IMAGE_CHANNELS[number]
export type MaterialNormalConvention = 'opengl' | 'directx'
/** glTF UV convention. Offsets and pivots are in UV units, rotation in degrees. */
export interface MaterialUvTransform {
  set: number; offsetU: number; offsetV: number; scaleU: number; scaleV: number; rotation: number; pivotU: number; pivotV: number
}
export const DEFAULT_MATERIAL_UV: MaterialUvTransform = { set: 0, offsetU: 0, offsetV: 0, scaleU: 1, scaleV: 1, rotation: 0, pivotU: 0, pivotV: 0 }
/** Authored patterns repeat over one UV tile. The algorithm number fixes the Noise bake across project reloads. */
export interface MaterialCheckerSettings { colorA: string; colorB: string; tilesU: number; tilesV: number }
export interface MaterialNoiseSettings { algorithm: 1; seed: number; scale: number; octaves: number }
export const MATERIAL_PATTERN_LIMITS = { tiles: 64, seed: 0xffffffff, scale: 32, octaves: 4 } as const
export const DEFAULT_MATERIAL_CHECKER: MaterialCheckerSettings = { colorA: '#13344a', colorB: '#f2f1d0', tilesU: 8, tilesV: 8 }
export const DEFAULT_MATERIAL_NOISE: MaterialNoiseSettings = { algorithm: 1, seed: 7, scale: 6, octaves: 3 }
export type MaterialGraphNode = { id: string } & (
  | { kind: 'color'; color: string }
  | { kind: 'mix'; factor: number }
  | { kind: 'number'; value: number; channel: 'roughness' | 'metalness' | 'specular' }
  | { kind: 'material'; color: string; roughness: number; metalness: number; specular: number }
  | { kind: 'bitmap'; image: number }
  | { kind: 'uvTransform'; transform: MaterialUvTransform }
  | { kind: 'channelExtract'; channel: MaterialImageChannel }
  | { kind: 'compositeColor'; opacity: number }
  | { kind: 'mask' }
  | { kind: 'layerStack' }
  | { kind: 'projectImage' }
  | ({ kind: 'checker' } & MaterialCheckerSettings)
  | ({ kind: 'noise' } & MaterialNoiseSettings)
  | { kind: 'normalDecode'; convention: MaterialNormalConvention; strength: number }
)
export interface MaterialPort { id: string; label: string; type: 'color' | 'number' | 'uv' | 'texture-color' | 'texture-data' | 'texture-scalar' | 'texture-normal' }
export interface MaterialPortRef { node: string; port: string }
export interface MaterialGraphLink { from: MaterialPortRef; to: MaterialPortRef }
/** Logical canvas pixels before the editor's pan and zoom. Both axes can be negative. */
export interface MaterialGraphPoint { x: number; y: number }
export interface MaterialGraph {
  version: 1 | 2; nodes: readonly MaterialGraphNode[]; links: readonly MaterialGraphLink[]
  /** Optional positions keyed by stable card IDs. Unplaced cards use the automatic layout. */
  positions?: Readonly<Record<string, MaterialGraphPoint>>
}
const imageCards = new Set(MODEL_TEXTURE_INPUTS.map(([slot]) => `image:${slot}` as string))

const color: MaterialPort = { id: 'color', label: 'Color', type: 'color' }
const number: MaterialPort = { id: 'value', label: 'Value', type: 'number' }
const uv = { id: 'uv', label: 'UV', type: 'uv' } as const
const image = { id: 'image', label: 'Color Texture', type: 'texture-color' } as const
const data = { id: 'data', label: 'Raw RGBA', type: 'texture-data' } as const
const scalar = { id: 'scalar', label: 'Channel Texture', type: 'texture-scalar' } as const
const normal = { id: 'normal', label: 'Tangent Normal', type: 'texture-normal' } as const
export const SURFACE_PORTS = [
  { id: 'color', label: 'Base Color', type: 'color' },
  { id: 'specular', label: 'Specular', type: 'number' },
  { id: 'roughness', label: 'Roughness', type: 'number' },
  { id: 'metalness', label: 'Metallic', type: 'number' },
] as const satisfies readonly MaterialPort[]
/** Real PBR texture links coexist with the legacy image binding cards. */
export const MATERIAL_TEXTURE_PORTS = [
  { id: 'map', label: 'Base Color Map', type: 'texture-color' },
  { id: 'emissiveMap', label: 'Emission Map', type: 'texture-color' },
  { id: 'aoMap', label: 'Occlusion Map', type: 'texture-scalar' },
  { id: 'roughnessMap', label: 'Roughness Map', type: 'texture-scalar' },
  { id: 'metalnessMap', label: 'Metallic Map', type: 'texture-scalar' },
  { id: 'normalMap', label: 'Normal Map', type: 'texture-normal' },
] as const satisfies readonly MaterialPort[]
export type MaterialTexturePortId = typeof MATERIAL_TEXTURE_PORTS[number]['id']

/** Match each assignment-local stack output with its typed graph fallback. */
export function materialStackFallbackPort(port: MaterialTexturePortId): string { return `${port}Fallback` }

const inputPorts = {
  base: [], color: [], number: [], material: [], output: [...SURFACE_PORTS, ...MATERIAL_TEXTURE_PORTS],
  mix: [{ ...color, id: 'color1', label: 'Color 1' }, { ...color, id: 'color2', label: 'Color 2' },
    { ...image, id: 'image1', label: 'Texture 1' }, { ...image, id: 'image2', label: 'Texture 2' }],
  compositeColor: [{ ...image, id: 'background', label: 'Background' }, { ...image, id: 'foreground', label: 'Foreground' }],
  mask: [image, { ...scalar, id: 'coverage', label: 'Coverage' }],
  normalDecode: [data],
  checker: [uv], noise: [uv], bitmap: [uv], uvTransform: [], channelExtract: [data],
  layerStack: MATERIAL_TEXTURE_PORTS.map(port => ({ ...port, id: materialStackFallbackPort(port.id), label: `Fallback ${port.label}` })),
  projectImage: [{ ...image, id: 'fallback', label: 'Fallback Map' }],
} satisfies Record<MaterialGraphKind, readonly MaterialPort[]>
const outputPorts = { base: SURFACE_PORTS, color: [color], number: [number], material: SURFACE_PORTS, output: [], mix: [color, image],
  bitmap: [image, data, { ...scalar, id: 'alpha', label: 'Alpha' }], uvTransform: [uv], channelExtract: [scalar],
  checker: [image], noise: [image, { ...scalar, label: 'Noise Texture' }],
  compositeColor: [image], mask: [image], normalDecode: [normal], layerStack: MATERIAL_TEXTURE_PORTS, projectImage: [image] } satisfies Record<MaterialGraphKind, readonly MaterialPort[]>

/** New materials edit unconnected output values directly. Saved graphs can
 * still address the legacy Base Material node and its existing links. */
export const DEFAULT_MATERIAL_GRAPH: MaterialGraph = { version: 1, nodes: [], links: [] }

/** Expose map sockets from the first edit. A legacy same-port link from
 * Base Material to Output supplies exactly the value the unconnected input
 * already reads. Preserve other links, node IDs and positions, and leave the
 * saved graph untouched until an edit publishes this graph. */
export function materialGraphForEditing(graph = DEFAULT_MATERIAL_GRAPH): MaterialGraph {
  const links = graph.links.filter(({ from, to }) => from.node !== 'base' || to.node !== 'output' || from.port !== to.port)
  return graph.version === 2 && links.length === graph.links.length ? graph : { ...graph, version: 2, links }
}

/** Return typed sockets in UI tab order. The original two-argument contract
 * returns v1 sockets, including the two uniform inputs on Mix Color. */
export function materialGraphPorts(kind: MaterialGraphKind, direction: 'input' | 'output', version: MaterialGraph['version'] = 1): readonly MaterialPort[] {
  const ports = direction === 'input' ? inputPorts[kind] : outputPorts[kind]
  return version === 2 ? ports : ports.filter(port => port.type === 'number' || port.type === 'color')
}

/** Resolve the two built-in nodes and the authored node kinds by stable ID. */
export function materialNodeKind(graph: MaterialGraph, id: string): MaterialGraphKind | undefined {
  if (id === 'base' || id === 'output') return id
  return graph.nodes.find(node => node.id === id)?.kind
}

/** Compare terminal identity; a source may fan out to arbitrarily many valid inputs within the graph budget. */
export function sameMaterialPort(a: MaterialPortRef, b: MaterialPortRef): boolean {
  return a.node === b.node && a.port === b.port
}

/** Link two compatible ports, replacing the target's previous link only if the result is acyclic. */
export function connectMaterialPorts(graph: MaterialGraph, from: MaterialPortRef, to: MaterialPortRef): MaterialGraph | undefined {
  const next = { ...graph, links: [...graph.links.filter(link => !sameMaterialPort(link.to, to)), { from, to }] }
  return validMaterialGraph(next) ? next : undefined
}

/** Validate finite factors, endpoint direction and types, unique inputs and a bounded acyclic graph. */
export function validMaterialGraph(value: unknown): value is MaterialGraph {
  const graph = value as MaterialGraph | undefined
  if (!graph || graph.version !== 1 && graph.version !== 2 || !Array.isArray(graph.nodes) || graph.nodes.length > MAX_MATERIAL_GRAPH_NODES
    || !Array.isArray(graph.links) || graph.links.length > MAX_MATERIAL_GRAPH_NODES * (graph.version === 2 ? 4 : 2) + SURFACE_PORTS.length + MATERIAL_TEXTURE_PORTS.length) return false
  const ids = new Set(['base', 'output'])
  for (const node of graph.nodes) {
    if (!node || typeof node.id !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/i.test(node.id) || ids.has(node.id) || !validNode(node, graph.version)) return false
    ids.add(node.id)
  }
  if (graph.positions !== undefined && !validPositions(graph.positions, ids)) return false
  const inputs = new Set<string>()
  const parents = new Map<string, string[]>()
  for (const link of graph.links) {
    const source = link?.from && materialNodeKind(graph, link.from.node)
    const target = link?.to && materialNodeKind(graph, link.to.node)
    if (!source || !target) return false
    const from = materialGraphPorts(source, 'output', graph.version).find(port => port.id === link.from.port)
    const to = materialGraphPorts(target, 'input', graph.version).find(port => port.id === link.to.port)
    const key = `${link.to.node}.${link.to.port}`
    if (!from || !to || from.type !== to.type || inputs.has(key)) return false
    inputs.add(key)
    parents.set(link.to.node, [...(parents.get(link.to.node) ?? []), link.from.node])
  }
  const visited = new Set<string>(), visiting = new Set<string>()
  /** Traverse incoming edges once per node, including disconnected subgraphs. */
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return false
    if (visited.has(id)) return true
    visiting.add(id)
    if (parents.get(id)?.some(parent => !visit(parent))) return false
    visiting.delete(id)
    visited.add(id)
    return true
  }
  return Array.from(ids).every(visit)
}

/** Accept bounded coordinates for built-ins, live authored nodes and revision-bound image slots. */
function validPositions(positions: NonNullable<MaterialGraph['positions']>, ids: ReadonlySet<string>): boolean {
  if (!positions || typeof positions !== 'object' || Array.isArray(positions)) return false
  const entries = Object.entries(positions)
  const coordinate = (value: number) => Number.isFinite(value) && Math.abs(value) <= MATERIAL_GRAPH_POSITION_LIMIT
  return entries.length <= ids.size + imageCards.size && entries.every(([id, point]) =>
    (ids.has(id) || imageCards.has(id)) && point && coordinate(point.x) && coordinate(point.y))
}

/** Check typed authored controls. Built-in base and output identities are reserved. */
function validNode(node: MaterialGraphNode, version: MaterialGraph['version']): boolean {
  const unit = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1
  const hex = (value: string) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
  const integer = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max
  switch (node.kind) {
    case 'color': return hex(node.color)
    case 'mix': return unit(node.factor)
    case 'number': return unit(node.value) && ['roughness', 'metalness', 'specular'].includes(node.channel)
    case 'material': return hex(node.color) && unit(node.roughness) && unit(node.metalness) && unit(node.specular)
    case 'bitmap': return version === 2 && Number.isInteger(node.image) && node.image >= -1 && node.image < 2048
    case 'channelExtract': return version === 2 && MATERIAL_IMAGE_CHANNELS.includes(node.channel)
    case 'compositeColor': return version === 2 && unit(node.opacity)
    case 'layerStack':
    case 'projectImage':
    case 'mask': return version === 2
    case 'checker': return version === 2 && hex(node.colorA) && hex(node.colorB)
      && integer(node.tilesU, 1, MATERIAL_PATTERN_LIMITS.tiles) && integer(node.tilesV, 1, MATERIAL_PATTERN_LIMITS.tiles)
    case 'noise': return version === 2 && node.algorithm === 1 && integer(node.seed, 0, MATERIAL_PATTERN_LIMITS.seed)
      && integer(node.scale, 1, MATERIAL_PATTERN_LIMITS.scale) && integer(node.octaves, 1, MATERIAL_PATTERN_LIMITS.octaves)
    case 'normalDecode': return version === 2 && (node.convention === 'opengl' || node.convention === 'directx')
      && Number.isFinite(node.strength) && node.strength >= 0 && node.strength <= 4
    case 'uvTransform': {
      const t = node.transform
      return version === 2 && !!t && [0, 1, 2, 3].includes(t.set)
        && [t.offsetU, t.offsetV, t.pivotU, t.pivotV].every(v => Number.isFinite(v) && Math.abs(v) <= 64)
        && [t.scaleU, t.scaleV].every(v => Number.isFinite(v) && Math.abs(v) >= .001 && Math.abs(v) <= 64)
        && Number.isFinite(t.rotation) && Math.abs(t.rotation) <= 360
    }
    default: return false
  }
}
